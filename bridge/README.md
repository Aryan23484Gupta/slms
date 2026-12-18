# SLMS fingerprint bridge (LAN devices)

Use this when your eSSL / ZKTeco fingerprint machine cannot reach the internet by itself
(no "Cloud Server" / ADMS menu, or ADMS cannot connect). The bridge runs on a Windows PC in the
library that is on the same Wi-Fi / LAN as the machine. It reads punches over the ZK protocol
(port 4370) every 30 seconds and uploads them to SLMS. SLMS then checks the student in or out with
the same rules as a QR scan. Uploading the same punch twice never creates a second record.

If the machine has a Cloud Server / ADMS menu, you do not need this program: follow
**Attendance > Fingerprint > Cloud (ADMS)** in SLMS instead.

## 1. In SLMS (library owner)

1. Open **Attendance > Fingerprint**, switch fingerprint attendance **On**.
2. Choose how students are matched: **Member number** (default) or **Fingerprint ID**
   (set on each student's profile). Enrol each student on the machine with that number as the User ID.
3. **Add device**, mode **LAN bridge**. Give it a name and a serial number (the machine's serial from
   *Menu > System info*, or any code like `BRIDGE-0001`). SLMS shows a **bridge key once**; copy it.

## 2. On the library PC

1. Install Node.js 18 or newer from https://nodejs.org.
2. Copy this `bridge` folder to the PC, open a Command Prompt in it and run `npm install`.
3. Copy `config.example.json` to `config.json` and fill in:
   - `server`: your SLMS API address (for example `https://slms-tjed.onrender.com`)
   - for each device: `ip` (from the machine's *Comm > Ethernet* menu; give it a fixed IP),
     `port` (normally 4370), `serialNumber` and `bridgeKey` exactly as in SLMS.
4. Run `npm run test-connection`. It does one round and prints how many punches it read and uploaded.
5. Run `npm start` (or double-click `start-bridge.bat`) to keep it running.

### Start with Windows

Press `Win + R`, type `shell:startup`, and put a shortcut to `start-bridge.bat` in that folder.
The batch file restarts the bridge if it ever stops. Keep the PC set to never sleep while the library is open.

## Notes

- `state.json` remembers the last uploaded punch per device. Deleting it is safe: the server ignores duplicates.
- Punches older than 72 hours (server setting `BIOMETRIC_MAX_PUNCH_AGE_HOURS`) are logged but not turned
  into attendance, so a machine with a wrong clock or an old log does not create fake visits.
- The machine's clock should be correct and in the library's time zone. The bridge sends the local time and
  SLMS reads it in the library's time zone.
- If you lose the key, use **Reset key** in SLMS and paste the new key into `config.json`.
- `npm test` runs the bridge's own unit tests.
