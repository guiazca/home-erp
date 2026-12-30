// Barrel of the design system. Import from here ('ui'); the folders below are the layers:
// primitives (no rule, no label) -> feedback and fields (built on primitives) -> patterns (whole screens' blocks).
// Rules and the list of what is public: see README.md.

export { NavMenu, type NavGroup } from './NavMenu';
export { DataTable, type Column } from './DataTable';

export { Button } from './primitives/Button';
export { Alert } from './primitives/Alert';
export { Input, Select } from './primitives/Input';
export { Badge } from './primitives/Badge';

export { Loading } from './feedback/Loading';
export { EmptyState } from './feedback/EmptyState';
export { ErrorAlert, StaleDataAlert, problemMessage } from './feedback/messages';
export { QueryState } from './feedback/QueryState';

export { Field } from './primitives/Field';
export { TextField } from './fields/TextField';
export { SelectField } from './fields/SelectField';
export { DateField } from './fields/DateField';
export { Checkbox } from './fields/Checkbox';
export { DecimalInput, MoneyField } from './fields/DecimalInput';

export { StatCard } from './patterns/StatCard';
export { FormCard } from './patterns/FormCard';
export { ConfirmDialog } from './patterns/ConfirmDialog';
export { UnsavedChangesGuard, useIsDirty, useSavedBaseline } from './patterns/UnsavedChangesGuard';
export { useFocusOnOpen } from './patterns/useFocusOnOpen';
export { useFocusAndRestore } from './patterns/useFocusAndRestore';
