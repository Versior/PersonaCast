import type { StoryState } from '@/types/contract';

interface Props {
  state: StoryState | null;
  prompt: string;
  onVote?: (optionId: string) => void;
}

export function VoteOverlay({ state, prompt, onVote }: Props) {
  if (!state?.voting_active) return null;
  const totalVotes = state.options.reduce((sum, option) => sum + option.votes, 0);
  return (
    <aside className="stage-vote" aria-label="故事投票">
      <header>
        <div>
          <span>STORY BRANCH</span>
          <h2>{prompt || '下一步由你决定'}</h2>
        </div>
        <strong>
          {state.remaining_sec}
          <small>s</small>
        </strong>
      </header>
      <div className="stage-vote__options">
        {state.options.map((option) => {
          const share = totalVotes ? Math.round(option.votes * 100 / totalVotes) : 0;
          return <button
            className="stage-vote__option"
            key={option.id}
            type="button"
            onClick={() => onVote?.(option.id)}
            aria-label={`投票：${option.label}`}
          >
            <span className="stage-vote__fill" style={{ width: `${share}%` }} />
            <span className="stage-vote__label">{option.label}</span>
            <strong>{share}%</strong>
          </button>;
        })}
      </div>
    </aside>
  );
}
