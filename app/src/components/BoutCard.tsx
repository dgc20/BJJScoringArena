import { displayName, formatClock, periodLabel, resultLine, winnerSide } from '../lib/schedule';
import type { RunningOrderRow } from '../lib/types';

interface Props {
  row: RunningOrderRow;
  now: Date;
  estimate: Date | null;
  highlighted: boolean;
}

const STATUS_LABEL: Record<RunningOrderRow['status'], string> = {
  scheduled: 'Upcoming',
  on_deck: 'On deck',
  live: 'Live',
  final: 'Final',
  cancelled: 'Cancelled',
};

export function BoutCard({ row, now, estimate, highlighted }: Props) {
  const winner = winnerSide(row);
  const result = resultLine(row);

  return (
    <li
      id={`bout-${row.bout_id}`}
      className={`bout bout-${row.status}${highlighted ? ' bout-highlight' : ''}${row.is_main_event ? ' bout-main' : ''}`}
    >
      <div className="bout-top">
        <span className="bout-order">{row.is_main_event ? 'Main event' : `Bout ${row.bout_order}`}</span>
        <span className={`pill pill-${row.status}`}>{STATUS_LABEL[row.status]}</span>
      </div>

      <div className="fighters">
        <Fighter name={row.athlete_a_name} gym={row.athlete_a_gym} belt={row.belt_a} won={winner === 'a'} lost={winner === 'b'} />
        <span className="vs">vs</span>
        <Fighter name={row.athlete_b_name} gym={row.athlete_b_gym} belt={row.belt_b} won={winner === 'b'} lost={winner === 'a'} />
      </div>

      <div className="bout-bottom">
        {row.status === 'live' && <LiveClock row={row} now={now} />}
        {row.status === 'final' && result && <span className="result">{result}</span>}
        {(row.status === 'scheduled' || row.status === 'on_deck') && (
          <span className="muted">
            {estimate
              ? `Est. start ${estimate.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
              : 'Start time to be announced'}
          </span>
        )}
      </div>
    </li>
  );
}

function Fighter(props: { name: string | null; gym: string | null; belt: string | null; won: boolean; lost: boolean }) {
  return (
    <div className={`fighter${props.won ? ' fighter-won' : ''}${props.lost ? ' fighter-lost' : ''}`}>
      <span className="fighter-name">
        {displayName(props.name)}
        {props.won && <span className="win-mark" aria-label="winner"> ✓</span>}
      </span>
      <span className="fighter-meta">
        {[props.gym, props.belt && `${props.belt} belt`].filter(Boolean).join(' · ') || '\u00a0'}
      </span>
    </div>
  );
}

/** Period label + time elapsed in the current period, counted from period_started_at. */
function LiveClock({ row, now }: { row: RunningOrderRow; now: Date }) {
  if (!row.current_period || !row.period_started_at) return <span className="live">Starting</span>;
  const label = periodLabel(row.current_period, row.regulation_periods);
  if (row.period_ended_at) return <span className="live">{label} ended · break</span>;
  const length = row.current_period <= row.regulation_periods ? row.round_length_s : row.ot_length_s ?? row.round_length_s;
  const elapsed = Math.min((now.getTime() - Date.parse(row.period_started_at)) / 1000, length);
  return (
    <span className="live">
      <span className="live-dot" aria-hidden="true" /> {label} {formatClock(elapsed)}
    </span>
  );
}
