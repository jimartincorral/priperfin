// Command phone-link gives PriPerFin an HTTPS address phones can open, through
// a Tailscale node built into it (tsnet) and Tailscale Funnel. The PriPerFin
// server starts it while "Use on your phone" is on, and stops it by closing its
// standard input.
//
// It forwards everything to the server's phone-only entrance and decides
// nothing about who may come in: that is the gate's job, in apps/api/src/phone.
//
// It reports on standard output, one JSON object per line; see event.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"time"

	"tailscale.com/client/local"
	"tailscale.com/envknob"
	"tailscale.com/ipn"
	"tailscale.com/ipn/ipnstate"
	"tailscale.com/tailcfg"
	"tailscale.com/tsnet"
)

// What the server is told. The user acts on sign-in and approve; the rest is
// waiting, being ready, or a problem that is being retried.
const (
	stateStarting  = "starting"
	stateSignIn    = "sign-in"   // open url and sign in to Tailscale
	stateApprove   = "approve"   // open url and allow this address
	statePreparing = "preparing" // certificate and address on their way
	stateReady     = "ready"
	stateError     = "error"
)

type event struct {
	State   string `json:"state"`
	URL     string `json:"url,omitempty"`
	Address string `json:"address,omitempty"`
	// When Tailscale will ask to sign in again, RFC 3339.
	Expires string `json:"expires,omitempty"`
	Message string `json:"message,omitempty"`
}

// reporter writes each event once: the loops below repeat what they see.
type reporter struct {
	mu   sync.Mutex
	out  io.Writer
	last event
}

func (r *reporter) report(e event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if e == r.last {
		return
	}
	r.last = e
	line, _ := json.Marshal(e)
	fmt.Fprintln(r.out, string(line))
}

func main() {
	dir := flag.String("dir", "", "where Tailscale's identity for this address is kept")
	target := flag.String("target", "", "the server's phone entrance, host:port")
	hostname := flag.String("hostname", "priperfin", "first part of the address")
	flag.Parse()
	log.SetOutput(os.Stderr)
	if *dir == "" || *target == "" {
		log.Fatal("phone-link: -dir and -target are required")
	}
	if err := os.MkdirAll(*dir, 0o700); err != nil {
		log.Fatalf("phone-link: %v", err)
	}

	// Tailscale's library uploads technical logs of its own by default.
	envknob.SetNoLogsNoSupport()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	// The server holds the other end of standard input, so a server that dies
	// without a word takes this process with it instead of leaving it behind.
	go func() {
		io.Copy(io.Discard, os.Stdin)
		stop()
	}()

	r := &reporter{out: os.Stdout}
	r.report(event{State: stateStarting})

	srv := &tsnet.Server{
		Dir:      *dir,
		Hostname: *hostname,
		// Sign-in links go to the user through report, never to a log.
		UserLogf: func(string, ...any) {},
		Logf:     debugLogf(),
	}
	if err := srv.Start(); err != nil {
		r.report(event{State: stateError, Message: err.Error()})
		os.Exit(1)
	}
	defer srv.Close()

	if err := serve(ctx, srv, *target, r); err != nil && ctx.Err() == nil {
		r.report(event{State: stateError, Message: err.Error()})
		srv.Close()
		os.Exit(1)
	}
}

func debugLogf() func(string, ...any) {
	if os.Getenv("PRIPERFIN_PHONE_LINK_DEBUG") == "true" {
		return log.Printf
	}
	return func(string, ...any) {}
}

// serve keeps the address open until ctx ends. When Tailscale wants a new
// sign-in it closes it, reports the link, and opens it again afterwards.
func serve(ctx context.Context, srv *tsnet.Server, target string, r *reporter) error {
	lc, err := srv.LocalClient()
	if err != nil {
		return err
	}
	for {
		if _, err := waitUntilAllowed(ctx, lc, r); err != nil {
			return err
		}
		// Not FunnelOnly: a phone that also runs Tailscale's own app reaches the
		// address inside the tailnet, and must get the same answer there.
		ln, err := srv.ListenFunnel("tcp", ":443")
		if err != nil {
			return err
		}
		web := newWebServer(target)
		go web.Serve(ln)

		err = watch(ctx, lc, r)
		web.Close()
		ln.Close()
		if err != nil {
			return err
		}
	}
}

// quietFor is how long Tailscale may have nothing to say before the user hears
// that something is wrong. A variable for the test.
var quietFor = 30 * time.Second

// waitUntilAllowed returns once this node is signed in and may be reached from
// the internet, reporting what the user has to do until then.
func waitUntilAllowed(ctx context.Context, lc *local.Client, r *reporter) (*ipnstate.Status, error) {
	var lastLogin, lastQuery time.Time
	var approval event
	heard := time.Now()
	for {
		st, err := lc.StatusWithoutPeers(ctx)
		if err != nil {
			return nil, err
		}
		e, next := assess(st)
		switch next {
		case doListen:
			return st, nil
		case doAskSignIn:
			// An expired sign-in has no link until one is asked for.
			if time.Since(lastLogin) > 30*time.Second {
				lastLogin = time.Now()
				if err := lc.StartLoginInteractive(ctx); err != nil {
					r.report(event{State: stateError, Message: err.Error()})
				}
			}
			fallthrough
		case doWait:
			if time.Since(heard) > quietFor {
				r.report(event{State: stateError, Message: "No answer from Tailscale"})
			}
		case doAskApproval:
			heard = time.Now()
			if time.Since(lastQuery) > 30*time.Second {
				lastQuery = time.Now()
				answer, err := lc.QueryFeature(ctx, "funnel")
				approval = approvalEvent(answer, err)
			}
			r.report(approval)
		case doReport:
			heard = time.Now()
			r.report(e)
		}
		if err := sleep(ctx, time.Second); err != nil {
			return nil, err
		}
	}
}

type action int

const (
	doWait action = iota
	doReport
	doAskSignIn
	doAskApproval
	doListen
)

// assess decides what one status means for the user.
func assess(st *ipnstate.Status) (event, action) {
	switch st.BackendState {
	case ipn.NeedsLogin.String():
		if st.AuthURL == "" {
			return event{}, doAskSignIn
		}
		return event{State: stateSignIn, URL: st.AuthURL}, doReport
	case ipn.NeedsMachineAuth.String():
		// Only in accounts that approve every new device by hand.
		return event{State: stateApprove, URL: "https://login.tailscale.com/admin/machines"}, doReport
	case ipn.Running.String():
		if st.Self == nil {
			return event{}, doWait
		}
		if ipn.NodeCanFunnel(st.Self) != nil || len(st.CertDomains) == 0 {
			return event{}, doAskApproval
		}
		return event{}, doListen
	}
	return event{}, doWait
}

// approvalEvent turns Tailscale's answer about Funnel into a link to open.
func approvalEvent(answer *tailcfg.QueryFeatureResponse, err error) event {
	switch {
	case err != nil:
		return event{State: stateError, Message: err.Error()}
	case answer.Complete:
		// Allowed already; this node just hasn't heard yet.
		return event{State: statePreparing}
	case answer.URL != "":
		return event{State: stateApprove, URL: answer.URL}
	}
	return event{State: stateError, Message: strings.TrimSpace(answer.Text)}
}

// watch reports the address once a phone can open it, and returns nil when
// Tailscale wants a new sign-in.
func watch(ctx context.Context, lc *local.Client, r *reporter) error {
	r.report(event{State: statePreparing})
	prepared := make(chan string, 1)
	prepareCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	go prepare(prepareCtx, lc, r, prepared)

	address := ""
	for {
		st, err := lc.StatusWithoutPeers(ctx)
		if err != nil {
			return err
		}
		if st.BackendState == ipn.NeedsLogin.String() {
			return nil
		}
		if address != "" {
			r.report(event{State: stateReady, Address: address, Expires: expiry(st)})
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case domain := <-prepared:
			address = "https://" + domain
		case <-time.After(5 * time.Second):
		}
	}
}

func expiry(st *ipnstate.Status) string {
	if st.Self == nil || st.Self.KeyExpiry == nil {
		return ""
	}
	return st.Self.KeyExpiry.UTC().Format(time.RFC3339)
}

// prepare waits for the certificate and for the public name to exist. A phone
// that opened the address before that would get an error page, and its router
// may remember for minutes that the name does not exist.
func prepare(ctx context.Context, lc *local.Client, r *reporter, done chan<- string) {
	var domain string
	for wait := 5 * time.Second; ; wait = min(wait*2, time.Minute) {
		st, err := lc.StatusWithoutPeers(ctx)
		if err == nil && len(st.CertDomains) == 0 {
			err = errors.New("Tailscale has not assigned an address yet")
		}
		if err == nil {
			domain = st.CertDomains[0]
			_, _, err = lc.CertPair(ctx, domain)
		}
		if err == nil {
			break
		}
		if ctx.Err() != nil {
			return
		}
		r.report(event{State: statePreparing, Message: err.Error()})
		if sleep(ctx, wait) != nil {
			return
		}
	}
	r.report(event{State: statePreparing})
	waitForName(ctx, domain, 10*time.Minute)
	if ctx.Err() == nil {
		done <- domain
	}
}

// waitForName asks the name servers of ts.net themselves, so that no cache on
// the way learns that the name is missing. It gives up after limit: some
// networks only allow their own DNS, and then the phone finds out by itself.
func waitForName(ctx context.Context, domain string, limit time.Duration) {
	ctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	for failures := 0; failures < 5; {
		servers, err := net.DefaultResolver.LookupNS(ctx, "ts.net")
		if err != nil || len(servers) == 0 {
			failures++
		} else {
			server := net.JoinHostPort(strings.TrimSuffix(servers[0].Host, "."), "53")
			authority := &net.Resolver{
				PreferGo: true,
				Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
					return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, network, server)
				},
			}
			found, err := authority.LookupHost(ctx, domain+".")
			if len(found) > 0 {
				return
			}
			var dnsErr *net.DNSError
			if !errors.As(err, &dnsErr) || !dnsErr.IsNotFound {
				failures++ // no answer, rather than "no such name yet"
			}
		}
		if sleep(ctx, 5*time.Second) != nil {
			return
		}
	}
}

func newWebServer(target string) *http.Server {
	to := &url.URL{Scheme: "http", Host: target}
	return &http.Server{
		Handler: &httputil.ReverseProxy{
			// Rewrite also drops every Forwarded and X-Forwarded-* the caller sent.
			Rewrite: func(pr *httputil.ProxyRequest) {
				pr.SetURL(to)
				pr.Out.Host = pr.In.Host
			},
			ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
				http.Error(w, "PriPerFin is not answering", http.StatusBadGateway)
			},
			ErrorLog: log.New(io.Discard, "", 0),
		},
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    32 << 10,
		// Strangers' failed handshakes are not worth a line each.
		ErrorLog: log.New(io.Discard, "", 0),
	}
}

func sleep(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}
