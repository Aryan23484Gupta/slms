// Short headlines for check-in/out problems returned by the API (`code` field).
const TITLES = {
  DUPLICATE_SCAN: 'Already scanned',
  INVALID_QR: 'Not a library QR code',
  WRONG_LIBRARY: 'Registered at another library',
  QR_REVOKED: 'Old QR code',
  CARD_INVALID: 'ID card not valid',
  STUDENT_REMOVED: 'Removed from library',
  STUDENT_NOT_FOUND: 'Student not found',
  MEMBERSHIP_INACTIVE: 'No active membership',
  OUTSIDE_PLAN_HOURS: 'Outside plan hours',
  OUTSIDE_SHIFT_HOURS: 'Outside shift hours',
  NOT_IN_SHIFT: 'Not enrolled in this shift',
  MEMBERSHIP_SUSPENDED: 'Membership suspended',
  LIBRARY_CLOSED: 'Library is closed',
  ALREADY_CHECKED_IN: 'Already inside',
  NOT_CHECKED_IN: 'Not checked in',
  ACCOUNT_INACTIVE: 'Account deactivated',
  SEAT_UNAVAILABLE: 'Seat not available',
  NO_SEATS: 'No free seats',
  LIBRARY_NOT_OPERATIONAL: 'Library not active',
  SCAN_TOO_OLD: 'Scan too old',
};

export const scanErrorTitle = (code) => TITLES[code] || "Couldn't record this scan";

/** Errors that are informational rather than a real problem at the desk. */
export const isSoftScanError = (code) => code === 'DUPLICATE_SCAN';
