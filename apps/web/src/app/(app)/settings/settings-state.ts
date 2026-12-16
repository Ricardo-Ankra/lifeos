export type SettingsFormValues = Record<string, string>;

export type SettingsState = {
  errors: Record<string, string>;
  saved: boolean;
  goalWarning: boolean;
  /** What the owner typed, so a failed save does not wipe the form. */
  values: SettingsFormValues | null;
};

export const initialSettingsState: SettingsState = {
  errors: {},
  saved: false,
  goalWarning: false,
  values: null,
};

/** What the Refresh now button last did. `outcome` is null before the first press. */
export type RefreshState = {
  outcome: 'ok' | 'blocked' | 'error' | 'skipped' | null;
  priced: number;
  notFound: number;
};

export const initialRefreshState: RefreshState = { outcome: null, priced: 0, notFound: 0 };
