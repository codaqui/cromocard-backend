export const GROUP_MESSAGE_REPORT_REASONS = [
  'SCAM_OR_OFF_PLATFORM_PAYMENT',
  'SPAM',
  'HARASSMENT_OR_HATE',
  'COUNTERFEIT_CARD',
  'OTHER',
] as const;

export type GroupMessageReportReason = (typeof GROUP_MESSAGE_REPORT_REASONS)[number];

export const CRITICAL_GROUP_MESSAGE_REASONS: readonly GroupMessageReportReason[] = [
  'SCAM_OR_OFF_PLATFORM_PAYMENT',
  'HARASSMENT_OR_HATE',
];

export const SPAM_GROUP_MESSAGE_REASONS: readonly GroupMessageReportReason[] = ['SPAM'];
