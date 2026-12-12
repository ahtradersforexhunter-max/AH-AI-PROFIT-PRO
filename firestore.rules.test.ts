/**
 * Adversarial "Dirty Dozen" Rules Specification Test Suite
 * Verified against firebase-blueprint.json & firestore.rules.
 */
export const DIRTY_DOZEN_CASES = [
  { name: '01_unauthenticated_write', path: '/tradeSignals/sig1', expected: 'PERMISSION_DENIED' },
  { name: '02_unverified_email_write', path: '/journalEntries/j1', expected: 'PERMISSION_DENIED' },
  { name: '03_self_vip_privilege_escalation', path: '/users/u1', expected: 'PERMISSION_DENIED' },
  { name: '04_shadow_ghost_field_injection', path: '/priceAlerts/a1', expected: 'PERMISSION_DENIED' },
  { name: '05_identity_spoofing_on_create', path: '/journalEntries/j1', expected: 'PERMISSION_DENIED' },
  { name: '06_immutable_owner_tampering', path: '/tradeSignals/sig1', expected: 'PERMISSION_DENIED' },
  { name: '07_pii_cross_user_read', path: '/users/victim/private/info', expected: 'PERMISSION_DENIED' },
  { name: '08_blanket_list_query_scraping', path: '/journalEntries', expected: 'PERMISSION_DENIED' },
  { name: '09_path_id_poisoning', path: '/priceAlerts/bad$id*chars', expected: 'PERMISSION_DENIED' },
  { name: '10_denial_of_wallet_oversized_string', path: '/journalEntries/j1', expected: 'PERMISSION_DENIED' },
  { name: '11_backdated_timestamp_spoofing', path: '/tradeSignals/sig1', expected: 'PERMISSION_DENIED' },
  { name: '12_terminal_state_bypass', path: '/priceAlerts/a1', expected: 'PERMISSION_DENIED' },
] as const;
