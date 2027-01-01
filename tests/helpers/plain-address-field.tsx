/** The suggesting address field as a plain labelled input; its own tests cover the suggestions. */
export function AddressField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string, picked: null) => void;
}) {
  return (
    <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value, null)} />
  );
}
