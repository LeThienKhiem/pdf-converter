/**
 * What happens to a customer's file, in one place so no page can promise more
 * than the code does. If the handling changes, change these and the privacy
 * policy together.
 */
export const FILE_PRIVACY =
  "We don't keep your uploaded file or your Excel output after the conversion. We send the file over an encrypted connection to Anthropic, which makes the Claude AI model. By default, Anthropic deletes it within 30 days and doesn't train its models on it.";

export const SHEETS_PRIVACY =
  "If you choose Google Sheets, we create the sheet in our own Google Drive, where anyone with the link can open it, so that you can copy it to your Drive. We delete our copy within 2 days.";
