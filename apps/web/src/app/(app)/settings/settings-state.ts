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
