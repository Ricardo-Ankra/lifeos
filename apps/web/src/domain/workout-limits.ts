// A workout's limits and the words that refuse one. The server checks with these, and so does the phone before
// anything waits without a connection, so this file must stay free of server code.

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 1440;
export const MAX_KCAL = 5000;

export const MINUTES_MESSAGE = 'Duration must be from 1 to 1,440 minutes.';
export const WHOLE_MINUTES_MESSAGE = 'Duration must be a whole number of minutes.';
export const KCAL_MESSAGE = 'Calories burned must be from 0 to 5,000 kcal.';
export const NO_WEIGHT_MESSAGE = 'Add your weight in Settings to get an estimate, or enter the energy.';
export const TOO_LONG_MESSAGE = 'That is too long to estimate. Enter the energy yourself.';
export const ENTER_KCAL_MESSAGE = 'Enter the energy.';
export const ENTER_NAME_MESSAGE = 'Enter a name.';
export const NAME_OR_ACTIVITY_MESSAGE = 'Enter a name, or choose an activity.';
export const PLAN_DAYS_MESSAGE = 'Choose from 1 to 7 days.';
