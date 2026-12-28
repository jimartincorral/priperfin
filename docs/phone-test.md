# Testing PriPerFin on real phones

For the rough first version (step 0 of the [plan](pwa-plan.md)). It takes about
half an hour, with one Android phone and one iPhone.

**Use made-up data.** This version is not finished. In particular, it doesn't yet
lock a profile after several wrong PINs.

## Start it

### With Docker

This runs next to a PriPerFin you already have, with its own data. The first
command downloads the test version and the third takes a few minutes.

```bash
git clone -b claude/wizardly-keller-3g7xcw https://github.com/jimartincorral/priperfin.git priperfin-test
```

```bash
cd priperfin-test
```

```bash
docker build -t priperfin-test .
```

```bash
docker run -d --name priperfin-test -p 127.0.0.1:3001:3000 -v priperfin-test:/data priperfin-test
```

Open <http://localhost:3001> and create a profile.

### With the Windows or Mac app

Download the installer from the branch's latest
[Desktop CI run](https://github.com/jimartincorral/priperfin/actions/workflows/desktop-ci.yml)
(under **Artifacts**).

**It replaces a PriPerFin already installed on that computer and opens its data.**
Use a computer without PriPerFin if you can. Otherwise download a backup first
(**Settings → Backup & Restore**).

## Try it

1. On the computer: **Settings → Use on your phone → Set up**, and follow it.
2. Scan the QR code with the **Android** phone, add PriPerFin to the home screen,
   open it from there and enter the PIN.
3. The same with the **iPhone**.
4. On the iPhone, close the app fully and open it again.
5. Turn off Wi-Fi on a phone and use PriPerFin on mobile data.
6. Restart PriPerFin on the computer, then open it on both phones.
7. **Remove** one phone on the computer, then use PriPerFin on that phone.
8. Leave it a week, then open it on both phones.

## What to write down

| Question | Expected |
| --- | --- |
| Which Tailscale pages appeared, and was any of them confusing? | Sign in, then allow the address |
| Did Tailscale ask for anything else, such as what you use it for? | Unknown |
| How long did "Getting your address ready" take? | Up to 10 minutes, once |
| Did Windows or macOS show a firewall or network question? Did it work after refusing? | Unknown |
| Did antivirus software complain about `priperfin-phone`? | No |
| Did Android show an **Install** button, or steps to do it by hand? | A button |
| Did the iPhone app open straight to the PIN, or ask for a code? | Straight to the PIN |
| Did both phones still work after the restart, and a week later? | Yes, with only the PIN |
| Did the removed phone show "Connect this phone"? | Yes |
| Was it fast enough on mobile data? | Unknown |

One more, if you have time: in Tailscale's
[machine list](https://login.tailscale.com/admin/machines), open **priperfin** and
choose **Expire key**. PriPerFin should ask you to sign in again, and the phones
should then work without connecting them again.

If a step hangs, note what the screen says. For more detail, add
`-e PRIPERFIN_PHONE_LINK_DEBUG=true` to `docker run` and look at
`docker logs priperfin-test`. That log can contain sign-in links, so don't post it.

## Afterwards

Remove **priperfin** from Tailscale's machine list, so that the finished version can
have the same name. Then delete the test and its data:

```bash
docker rm -f priperfin-test
```

```bash
docker volume rm priperfin-test
```

## Not in this version

The message for when the computer is off, the lock after wrong PINs, fonts that load
without Google, room for the notch, and the warning before Tailscale's sign-in runs
out.
