import { displayName, formatClock, periodElapsedSeconds, periodLabel, resultLine, roundLines, winnerSide } from '../lib/schedule';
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
  const rounds = roundLines(row);

  return (
    <li
      id={`bout-${row.bout_id}`}
      className={`bout bout-${row.status}${highlighted ? ' bout-highlight' : ''}${row.is_main_event ? ' bout-main' : ''}`}
    >
      <div className="bout-top">
        <span className="bout-order">
          {[row.is_main_event ? 'Main event' : `Bout ${row.bout_order}`, row.is_championship && 'Championship'].filter(Boolean).join(' · ')}
        </span>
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
      {rounds.length > 0 && (
        <ul className="rounds" aria-label="Rounds">
          {rounds.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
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

/** Period label + match clock, which stands still while the period is paused. */
function LiveClock({ row, now }: { row: RunningOrderRow; now: Date }) {
  const elapsed = periodElapsedSeconds(row, now);
  if (!row.current_period || elapsed === null) return <span className="live">Starting</span>;
  const label = periodLabel(row.current_period, row.regulation_periods);
  if (row.period_ended_at) {
    const next = row.next_step === 'overtime' ? 'overtime next' : row.next_step === 'ref_decision' ? 'referee decision' : 'break';
    return <span className="live">{label} ended · {next}</span>;
  }
  if (row.period_paused_at) return <span className="live">{label} {formatClock(elapsed)} · paused</span>;
  return (
    <span className="live">
      <span className="live-dot" aria-hidden="true" /> {label} {formatClock(elapsed)}
    </span>
  );
}
