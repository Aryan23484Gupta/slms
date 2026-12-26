import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarOff, ChevronRight, Target, TrendingUp, Trophy } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { BadgeIcon, FlameIcon, GoalDialog, GoalRing, WeekStrip } from '../../components/StudyStreak.jsx';
import { Badge, Button, Card, ErrorState, PageHeader, PageLoader } from '../../components/ui/index.js';
import { formatMinutes } from '../../utils/format.js';
import { goalMessage, holidayNote, ordinal, weekMessage } from '../../utils/streaks.js';

const days = (n) => `${n} day${n === 1 ? '' : 's'}`;

function boardLine(board) {
  if (!board.visible) return { title: 'Monthly Top 10', text: 'Your name is hidden from the list' };
  if (!board.rank) return { title: 'Monthly Top 10', text: 'Study this month to join the list' };
  return { title: `You are ${ordinal(board.rank)} this month`, text: `${board.shift ? `${board.shift.name} · ` : ''}${formatMinutes(board.minutes)} studied` };
}

/** Student: today's goal, the current streak, this week, badges and the way to the leaderboard. */
export default function StudentStreak() {
  const { data: d, error, refetch } = useFetch('/me/streak');
  const [goalOpen, setGoalOpen] = useState(false);
  if (!d) return error ? <ErrorState message={error} onRetry={refetch} /> : <PageLoader />;
  const goal = goalMessage(d.today, d.streak.current);
  const note = holidayNote(d.week.days, d.today.date);
  const board = boardLine(d.board);

  return (
    <>
      <PageHeader title="My study streak" description="Reach your daily goal at the library to keep your streak going." />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Card>
            <div className="flex items-center gap-5">
              <GoalRing minutes={d.today.minutes} goal={d.today.goalMinutes} />
              <div className="min-w-0">
                <p className="text-xs text-slate-500">Today&apos;s goal</p>
                <p className="text-xl font-bold text-slate-900">{goal.title}</p>
                <p className="mt-0.5 text-sm text-slate-600">{goal.text}</p>
                <Button variant="link" icon={Target} className="mt-2" onClick={() => setGoalOpen(true)}>
                  Change goal
                </Button>
              </div>
            </div>
          </Card>
          <Card>
            <div className="mb-4 flex items-center gap-3">
              <FlameIcon className="size-11" active={d.streak.current > 0} />
              <div className="flex-1">
                <p className="text-2xl font-bold text-slate-900">{days(d.streak.current)}</p>
                <p className="text-xs text-slate-500">Current streak</p>
              </div>
              <div className="text-right">
                <p className="font-semibold text-slate-900">{days(d.streak.best)}</p>
                <p className="text-xs text-slate-500">Best streak</p>
              </div>
            </div>
            <WeekStrip days={d.week.days} />
            {note && (
              <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <CalendarOff className="size-4 shrink-0" aria-hidden /> {note}
              </p>
            )}
          </Card>
          <Link to="/student/leaderboard" className="card flex items-center gap-3 p-4 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none">
            <span className="rounded-lg bg-blue-50 p-2 text-primary">
              <Trophy className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-slate-900">{board.title}</span>
              <span className="block text-xs text-slate-500">{board.text}</span>
            </span>
            <ChevronRight className="size-5 text-slate-400" aria-hidden />
          </Link>
          <div className="card flex items-center gap-3 p-4">
            <span className="rounded-lg bg-green-50 p-2 text-success">
              <TrendingUp className="size-5" aria-hidden />
            </span>
            <span>
              <span className="block text-sm font-semibold text-slate-900">{formatMinutes(d.week.minutes)} this week</span>
              <span className="block text-xs text-slate-500">{weekMessage(d.week)}</span>
            </span>
          </div>
        </div>
        <Card title="Badges" description={`${d.badges.filter((b) => b.earned).length} of ${d.badges.length} earned`} flush>
          <ul className="divide-y divide-slate-100">
            {d.badges.map((b) => (
              <li key={b.key} className="flex items-center gap-3 px-5 py-3">
                <BadgeIcon badge={b} className="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900">{b.label}</span>
                  <span className="block text-xs text-slate-500">{b.description}</span>
                </span>
                {b.earned ? <Badge tone="green">Earned</Badge> : <span className="text-xs whitespace-nowrap text-slate-500">{`${b.progress} of ${b.target}`}</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <GoalDialog open={goalOpen} onClose={() => setGoalOpen(false)} current={d.today.goalMinutes} limits={d.goalLimits} onSaved={refetch} />
    </>
  );
}
