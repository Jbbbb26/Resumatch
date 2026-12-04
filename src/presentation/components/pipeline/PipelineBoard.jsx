import { PIPELINE_STAGES } from '../../../data/pipelineStages';
import { PipelineColumn } from './PipelineColumn';

export function PipelineBoard({ groupedByStage, isDarkMode, onView, onMove, onRequestReject }) {
  return (
    <div className="overflow-x-auto pb-3">
      <div className="flex min-w-max items-start gap-4">
        {PIPELINE_STAGES.map((stage) => (
          <PipelineColumn key={stage.id} stage={stage} applications={groupedByStage[stage.id] || []}
            isDarkMode={isDarkMode} onView={onView} onMove={onMove} onRequestReject={onRequestReject} />
        ))}
      </div>
    </div>
  );
}
