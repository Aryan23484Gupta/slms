# Fingerprint attendance (eSSL / ZKTeco)

Fingerprint machines sit next to QR check-in; nothing about QR, manual check-in or the attendance lists was
removed. Every punch goes through the same code as a QR scan (`services/attendance.js` checkIn / checkOut),
so membership, shift hours, seat and "already inside" rules are identical. Attendance rows get
`method: 'fingerprint'` (check-in) and `checkOutMethod: 'fingerprint'` (check-out).

Where: website **Entry & exit > Fingerprint** tab (also a **Fingerprint** button on the Attendance page);
app **Attendance tab > Fingerprint**. Settings and devices: library owner only; other librarians can view.

## Matching a punch to a student
- `Library.biometric = { enabled, matchBy: 'memberNo' | 'fingerprintId', debounceSeconds }`.
- `memberNo` (default): enrol each student on the machine with their member number as the user ID.
- `fingerprintId`: set the machine's user ID on the student profile (`User.fingerprintId`, unique per
  library among enrolled students).
- First punch = check-in, next punch = check-out. A repeat within `debounceSeconds` (default 60) is ignored.
- Removed students and unknown IDs are logged as `unmatched` / `rejected`, never counted.
- Punches older than `BIOMETRIC_MAX_PUNCH_AGE_HOURS` (72) or more than 10 minutes in the future are logged
  as `stale` / `rejected`. Every punch is stored once in `devicePunches` (unique device + user + time, kept
  90 days), so a device or the bridge resending its log never creates double attendance.

## Option 1: Cloud server (ADMS push)
1. Owner adds the device with its serial number (device menu: System Info), connection **Cloud (ADMS)**.
2. On the machine: Menu > Comm. > Cloud Server Setting: server address and port shown in SLMS, HTTPS on
   if available. Restart the machine.
3. The machine calls `GET /iclock/cdata?SN=...` (handshake), `POST /iclock/cdata?table=ATTLOG` (punches),
   `GET /iclock/getrequest` (commands, always "OK"). Unknown or paused serials get 404 and are ignored.
- Render serves only HTTPS. Machines that cannot do HTTPS must use option 2.
- ADMS has no password beyond the serial number. Optional `ADMS_ALLOWED_IPS` limits `/iclock` to the
  library's public IPs; otherwise prefer option 2 for stronger security.

## Option 2: LAN bridge
1. Owner adds the device with connection **LAN bridge**; SLMS shows a bridge key once (stored hashed).
2. On a PC in the library, run the program in `bridge/` (see `bridge/README.md`). It reads the machine over
   the ZK protocol (port 4370) every 30 s and posts to `POST /api/biometric/bridge/punches` with headers
   `X-Device-Serial` and `Authorization: Bearer <bridge key>`. `GET /api/biometric/bridge/ping` checks setup.
3. Lost key: **Reset key** in SLMS (old key stops working at once).

## Librarian API (logged in)
`GET /api/biometric` (settings, devices, server address, last 24 h counts) · `PUT /api/biometric/settings` ·
`POST /api/biometric/devices` · `PATCH|DELETE /api/biometric/devices/:id` · `POST /api/biometric/devices/:id/key` ·
`GET /api/biometric/punches?result=&device=&page=` · `PUT /api/biometric/students/:id { fingerprintId }`.

## Auto check-out at shift end
Students still inside when their shift ends (plus the library's entry grace minutes) are checked out with
`checkOutMethod: 'system'`, `autoCheckoutReason: 'shift_end'`, check-out time = the shift end, in the
library's time zone (overnight shifts handled). It runs every `AUTO_CHECKOUT_INTERVAL_SECONDS` (60), and
also before the dashboard, the "Currently inside" list and every new check-in, so a restart or missed run
is caught up. The update only matches sessions still `in` with no check-out, so a manual check-out is never
overwritten and nothing is closed twice.
