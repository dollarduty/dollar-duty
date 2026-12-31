# Host it yourself

Dollar Duty can run from a computer of your own, with your budgets in a folder there and no cloud provider at all. One
small server gives your phone and browsers the app, and is their only way to the folder.

**This is new.** Try it on a copy of your budget first, and keep backups: with no Dropbox, nobody else has one.

## Start it

You need [Docker](https://docs.docker.com/get-docker/), and a folder for the budgets. Existing YNAB 4 budgets go in a
`YNAB` folder inside it, as in Dropbox: `budgets/YNAB/My Budget~1234ABCD.ynab4`.

```sh
mkdir -p budgets state   # made by you, or Docker makes them root's
(umask 077; openssl rand -base64 24 > password.txt)   # what you type to sign a device in
docker build -t dollar-duty .
docker run -d --name dollar-duty --restart unless-stopped \
  --user "$(id -u):$(id -g)" \
  -p 127.0.0.1:8484:8484 \
  -v "$PWD/budgets:/budgets" \
  -v "$PWD/state:/state" \
  -v "$PWD/password.txt:/run/password:ro" -e DOLLAR_DUTY_PASSWORD_FILE=/run/password \
  dollar-duty
```

Without Docker, with Node 22 or later:

```sh
npm ci && npm run build:server
DOLLAR_DUTY_FOLDER=./budgets DOLLAR_DUTY_STATE=./state DOLLAR_DUTY_PASSWORD_FILE=./password.txt node dist-server/server.mjs
```

| Setting | What it is |
|---|---|
| `DOLLAR_DUTY_FOLDER` | The folder that holds `YNAB/`. It must exist: a missing one is more likely an unmounted disk than a new start. |
| `DOLLAR_DUTY_PASSWORD_FILE` or `DOLLAR_DUTY_PASSWORD` | The password, 12 characters or more. |
| `DOLLAR_DUTY_STATE` | Where signed-in devices are remembered. It must be outside the budgets' folder. |
| `HOST`, `PORT` | `127.0.0.1` and `8484`. |

## Reach it from your phone

The app needs HTTPS anywhere but on the server itself: browsers give an `http://192.168…` page neither offline use nor the
locks a safe sync needs. The server speaks plain HTTP to this computer only, so put something in front of it:

- **[Tailscale](https://tailscale.com/kb/1312/serve)**, for your own devices and nobody else: `tailscale serve --bg 8484`.
- **A reverse proxy** you already run, such as [Caddy](https://caddyserver.com/docs/quick-starts/reverse-proxy). It must
  pass the `Host` header on and allow large uploads.

Don't put it on the open internet without need: the password is then all that stands before your budget.

## YNAB 4 beside it

YNAB 4 can open a budget in the same folder, on the same computer or over a file share, and each sees what the other writes.

**A folder copied between computers is not the same folder.** If Syncthing or Dropbox carries it to the computer YNAB 4
is on, two devices added at the same moment can take the same letter (`docs/storage.md`). Let the copy finish before you
add a device on either side.

## What it keeps, and what it doesn't do

- **Signed-in devices** stay signed in for a year. Changing the password and restarting signs every one out. After ten wrong passwords the
  server hears no more for 15 minutes; devices already signed in go on working.
- **One password, one person.** Whoever has it can open every budget in the folder.
- **Deleted budgets** move to `.dollar-duty-deleted` in the folder, and stay until you delete them.
- **The files are not encrypted** by Dollar Duty. Use an encrypted disk if you need that.
- **Feedback** can't be sent from the app: the server has nowhere to send it, on purpose.
- **Bank Import**, if you turn it on, still talks to SimpleFIN.
- **The privacy and docs pages** in it are the site's own, and describe Dropbox.
- **The command line** reads the folder on the server directly: `duty --folder ./budgets …`.
