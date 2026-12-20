import { TextField, type InputProps } from './TextField';

/** A date in the native picker; the value is the ISO day (YYYY-MM-DD), or '' when empty or incomplete. */
export function DateField(props: Omit<InputProps, 'type'>) {
  return <TextField {...props} type="date" />;
}
