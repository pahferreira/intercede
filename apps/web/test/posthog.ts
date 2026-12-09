export const pendingConsent = {
	opt_in_capturing: () => {},
	opt_out_capturing: () => {},
	reset: () => {},
	get_explicit_consent_status: () => "pending" as const,
};
