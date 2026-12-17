### Windows warning on first start

The exe is not code-signed. When you start it the first time, Windows SmartScreen shows **"Windows protected your PC"** (German: *"Der Computer wurde durch Windows geschützt"*). This is expected for unsigned apps:

1. Check the download first: in PowerShell `Get-FileHash .\BreachLab-{{VERSION}}-win-x64.zip` must show the value from `SHA256SUMS.txt`.
2. Click **More info** (*Weitere Informationen*), then **Run anyway** (*Trotzdem ausführen*). Windows asks only once per version.

Or remove the download mark before you unzip, then Windows does not ask: right-click the zip → **Properties** → tick **Unblock** (*Zulassen*) → OK, or in PowerShell `Unblock-File .\BreachLab-{{VERSION}}-win-x64.zip`.

No **Run anyway** button? Then Smart App Control (Windows 11) is on, and it blocks unsigned apps.

### Alternative: build it yourself

Needs [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.12 or later.

```
git clone --branch {{TAG}} https://github.com/speed-brain-ai/breachlab.git
cd breachlab
npm ci
npm start          # run BreachLab from the source
npm run dist       # or build dist\BreachLab-{{VERSION}}-portable.exe yourself
```

A build of your own is not downloaded, so it carries no download mark and SmartScreen does not ask.
