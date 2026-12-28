package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"tailscale.com/ipn/ipnstate"
	"tailscale.com/net/netns"
	"tailscale.com/tailcfg"
	"tailscale.com/tailcfg/nodecap"
	"tailscale.com/tsnet"
	"tailscale.com/tstest/integration"
	"tailscale.com/tstest/integration/testcontrol"
	"tailscale.com/types/logger"
)

func self(caps ...nodecap.Cap) *ipnstate.PeerStatus {
	m := tailcfg.NodeCapMap{}
	for _, c := range caps {
		m[c] = nil
	}
	return &ipnstate.PeerStatus{CapMap: m}
}

func TestAssess(t *testing.T) {
	allowed := self(nodecap.HTTPS, nodecap.Funnel)
	for _, c := range []struct {
		name  string
		st    ipnstate.Status
		state string
		want  action
	}{
		{"starting", ipnstate.Status{BackendState: "NoState"}, "", doWait},
		{"signed out, no link yet", ipnstate.Status{BackendState: "NeedsLogin"}, "", doAskSignIn},
		{"signed out", ipnstate.Status{BackendState: "NeedsLogin", AuthURL: "https://x/a"}, stateSignIn, doReport},
		{"device waits for the owner", ipnstate.Status{BackendState: "NeedsMachineAuth"}, stateApprove, doReport},
		{"funnel not allowed", ipnstate.Status{BackendState: "Running", Self: self(nodecap.HTTPS), CertDomains: []string{"a"}}, "", doAskApproval},
		{"https not allowed", ipnstate.Status{BackendState: "Running", Self: self(nodecap.Funnel)}, "", doAskApproval},
		{"allowed", ipnstate.Status{BackendState: "Running", Self: allowed, CertDomains: []string{"a"}}, "", doListen},
	} {
		e, got := assess(&c.st)
		if got != c.want || e.State != c.state {
			t.Errorf("%s: got %q/%d, want %q/%d", c.name, e.State, got, c.state, c.want)
		}
	}
}

func TestApprovalEvent(t *testing.T) {
	if e := approvalEvent(&tailcfg.QueryFeatureResponse{URL: "https://x/f"}, nil); e.State != stateApprove || e.URL != "https://x/f" {
		t.Errorf("link: %+v", e)
	}
	if e := approvalEvent(&tailcfg.QueryFeatureResponse{Complete: true}, nil); e.State != statePreparing {
		t.Errorf("complete: %+v", e)
	}
	if e := approvalEvent(&tailcfg.QueryFeatureResponse{Text: "ask your admin\n"}, nil); e.State != stateError || e.Message != "ask your admin" {
		t.Errorf("no link: %+v", e)
	}
	if e := approvalEvent(nil, errors.New("offline")); e.State != stateError {
		t.Errorf("error: %+v", e)
	}
}

func TestReporterSkipsRepeats(t *testing.T) {
	var out bytes.Buffer
	r := &reporter{out: &out}
	r.report(event{State: stateStarting})
	r.report(event{State: stateStarting})
	r.report(event{State: stateSignIn, URL: "u"})
	if got := strings.Count(out.String(), "\n"); got != 2 {
		t.Errorf("%d lines, want 2:\n%s", got, out.String())
	}
}

func TestProxy(t *testing.T) {
	var got *http.Request
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		got = req
		io.WriteString(w, "ok")
	}))
	target := strings.TrimPrefix(api.URL, "http://")
	front := httptest.NewServer(newWebServer(target).Handler)
	defer front.Close()

	req, _ := http.NewRequest("GET", front.URL+"/api/x?y=1", nil)
	req.Host = "priperfin.example.ts.net"
	req.Header.Set("X-Forwarded-For", "127.0.0.1")
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.StatusCode != 200 {
		t.Fatalf("%v %v", res, err)
	}
	if got.Host != "priperfin.example.ts.net" || got.URL.String() != "/api/x?y=1" {
		t.Errorf("arrived as %s %s", got.Host, got.URL)
	}
	if v := got.Header.Get("X-Forwarded-For"); v != "" {
		t.Errorf("the caller's X-Forwarded-For got through: %q", v)
	}

	api.Close()
	if res, err := http.Get(front.URL); err != nil || res.StatusCode != http.StatusBadGateway {
		t.Errorf("with the server gone: %v %v", res, err)
	}
}

// syncBuffer lets the test read while the reporter writes.
type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) find(state string) (event, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, line := range strings.Split(s.b.String(), "\n") {
		var e event
		if json.Unmarshal([]byte(line), &e) == nil && e.State == state {
			return e, true
		}
	}
	return event{}, false
}

// The journey up to being allowed, against Tailscale's own test control server:
// a real node that gets a sign-in link, is signed in, and is then allowed.
func TestSignInThenAllowed(t *testing.T) {
	netns.SetEnabled(false)
	defer netns.SetEnabled(true)
	control := &testcontrol.Server{
		DERPMap:                 integration.RunDERPAndSTUN(t, logger.Discard, "127.0.0.1"),
		DNSConfig:               &tailcfg.DNSConfig{Proxied: true, CertDomains: []string{"priperfin.tail-scale.ts.net"}},
		MagicDNSDomain:          "tail-scale.ts.net",
		RequireAuth:             true,
		DefaultNodeCapabilities: &tailcfg.NodeCapMap{nodecap.HTTPS: nil, nodecap.Funnel: nil},
		Logf:                    logger.Discard,
	}
	control.HTTPTestServer = httptest.NewUnstartedServer(control)
	control.HTTPTestServer.Start()
	defer control.HTTPTestServer.Close()

	srv := &tsnet.Server{
		Dir: t.TempDir(), Hostname: "priperfin", ControlURL: control.HTTPTestServer.URL,
		UserLogf: logger.Discard, Logf: logger.Discard,
	}
	defer srv.Close()
	if err := srv.Start(); err != nil {
		t.Fatal(err)
	}
	lc, err := srv.LocalClient()
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	out := &syncBuffer{}
	done := make(chan error, 1)
	go func() {
		_, err := waitUntilAllowed(ctx, lc, &reporter{out: out})
		done <- err
	}()

	for {
		if e, ok := out.find(stateSignIn); ok {
			if !control.CompleteAuth(e.URL) {
				t.Fatalf("not a sign-in link: %q", e.URL)
			}
			break
		}
		if err := sleep(ctx, 100*time.Millisecond); err != nil {
			t.Fatal("no sign-in link was reported")
		}
	}
	if err := <-done; err != nil {
		t.Fatalf("signed in but never allowed: %v", err)
	}
}

// With no internet, or with Tailscale blocked, the user must not be left looking
// at "Starting"; and it has to go on by itself once Tailscale answers.
func TestNoAnswerFromTailscale(t *testing.T) {
	netns.SetEnabled(false)
	defer netns.SetEnabled(true)
	defer func(d time.Duration) { quietFor = d }(quietFor)
	quietFor = time.Second

	srv := &tsnet.Server{
		Dir: t.TempDir(), Hostname: "priperfin", ControlURL: "http://127.0.0.1:1",
		UserLogf: logger.Discard, Logf: logger.Discard,
	}
	defer srv.Close()
	if err := srv.Start(); err != nil {
		t.Fatal(err)
	}
	lc, err := srv.LocalClient()
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	out := &syncBuffer{}
	go waitUntilAllowed(ctx, lc, &reporter{out: out})
	for {
		if e, ok := out.find(stateError); ok {
			if e.Message == "" {
				t.Error("no reason given")
			}
			return
		}
		if err := sleep(ctx, 100*time.Millisecond); err != nil {
			t.Fatal("nothing was reported")
		}
	}
}
