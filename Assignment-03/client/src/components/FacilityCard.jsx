import { money } from '../utils/format.js';

export default function FacilityCard({ facility, selected, date, onSelect }) {
  return (
    <article className={`card ${selected ? 'selected' : ''}`}>
      <h3>{facility.name}</h3>
      <p>{facility.type}</p>
      <dl>
        <dt>Capacity</dt><dd>{facility.capacity} people</dd>
        <dt>Price</dt><dd>{money(facility.pricePerHour)} per hour</dd>
        <dt>Free on {date}</dt><dd>{facility.freeSlots === null ? '—' : `${facility.freeSlots} of 14 hours`}</dd>
      </dl>
      <button type="button" className={selected ? '' : 'secondary'} aria-pressed={selected} onClick={() => onSelect(facility.id)}>
        {selected ? 'Selected' : `View schedule for ${facility.name}`}
      </button>
    </article>
  );
}
