import { Field, SelectField } from './Field.jsx';

export default function FacilityFilters({ filters, types, onChange, onClear }) {
  const set = (k) => (e) => onChange({ ...filters, [k]: e.target.value });
  return (
    <aside className="filters" aria-labelledby="h-filter">
      <h2 id="h-filter">Find a facility</h2>
      <Field id="q" label="Search by name" type="search" maxLength={40} placeholder="e.g. court" value={filters.q} onChange={set('q')} />
      <SelectField id="typeFilter" label="Type" value={filters.type} onChange={set('type')}>
        <option value="">All types</option>
        {types.map((t) => <option key={t} value={t}>{t}</option>)}
      </SelectField>
      <Field id="capacityFilter" label="Minimum capacity" type="number" min="0" max="100" step="1" placeholder="e.g. 10" value={filters.minCapacity} onChange={set('minCapacity')} />
      <SelectField id="availFilter" label="Availability on the selected date" value={filters.free} onChange={set('free')}>
        <option value="">Any</option>
        <option value="1">Has free slots</option>
      </SelectField>
      <button type="button" className="secondary" onClick={onClear}>Clear filters</button>
    </aside>
  );
}
