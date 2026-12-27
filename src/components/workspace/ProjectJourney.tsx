"use client";

import { ArrowRight, Check, Circle, FileCode2, GitBranch, ListChecks, MessageSquareText, PencilLine, Sparkles } from "lucide-react";

type Stage = {
  key: string;
  label: string;
  detail: string;
  section: string;
  complete: boolean;
  icon: typeof MessageSquareText;
};

export function ProjectJourney({
  projectName,
  activeSection,
  consultationStarted,
  hasConsultation,
  hasApprovedDirection,
  hasImplementationPlan,
  taskCount,
  progress,
  onNavigate,
}: {
  projectName: string;
  activeSection: string;
  consultationStarted: boolean;
  hasConsultation: boolean;
  hasApprovedDirection: boolean;
  hasImplementationPlan: boolean;
  taskCount: number;
  progress: number;
  onNavigate: (section: string) => void;
}) {
  const stages: Stage[] = [
    { key: "consultation", label: "Consultation", detail: "Shape the idea", section: "Consultation", complete: hasConsultation, icon: MessageSquareText },
    { key: "direction", label: "Product & technical report", detail: "Scope, architecture & stack", section: "Consultation", complete: hasApprovedDirection, icon: Sparkles },
    { key: "plan", label: "Implementation plan", detail: "Phases, tasks & dependencies", section: hasImplementationPlan ? "Planning" : "Consultation", complete: hasImplementationPlan, icon: GitBranch },
    { key: "prompts", label: "Atomic prompts", detail: "Review & copy one bounded task at a time", section: "Prompt Studio", complete: taskCount > 0, icon: FileCode2 },
    { key: "build", label: "Build & verify", detail: "Execute prompts and record evidence", section: "Tasks & Progress", complete: progress >= 100 && taskCount > 0, icon: ListChecks },
  ];
  const firstIncomplete = stages.findIndex((stage) => !stage.complete);
  const currentIndex = firstIncomplete === -1 ? stages.length - 1 : firstIncomplete;
  const hasApprovedWork = hasApprovedDirection;

  return (
    <section className="project-journey" aria-label={`Development journey for ${projectName}`}>
      <div className="project-journey-head">
        <div>
          <span className="project-journey-kicker"><GitBranch size={12} /> PROJECT ROUTE</span>
          <strong>{projectName}</strong>
        </div>
        {hasApprovedWork ? (
          <button type="button" className="project-journey-revise" onClick={() => onNavigate("Consultation")}>
            <PencilLine size={13} /> <span>Request a change</span>
          </button>
        ) : (
          <button type="button" className="project-journey-revise" onClick={() => onNavigate("Consultation")}>
            <MessageSquareText size={13} /> <span>Continue consultation</span>
          </button>
        )}
      </div>
      <div className="project-journey-track">
        {stages.map((stage, index) => {
          const Icon = stage.icon;
          const isCurrent = index === currentIndex;
          const consultationStageKey = hasConsultation || hasApprovedDirection ? "direction" : "consultation";
          const isViewing = activeSection === stage.section && (activeSection !== "Consultation" || stage.key === consultationStageKey);
          const inProgress = (stage.key === "consultation" && consultationStarted && !hasConsultation)
            || (stage.key === "prompts" && hasImplementationPlan && taskCount === 0)
            || (stage.key === "build" && taskCount > 0 && progress < 100);
          const state = stage.complete ? "complete" : isCurrent ? "current" : "upcoming";
          return (
            <button
              type="button"
              key={stage.key}
              className={`project-journey-step is-${state}${isViewing ? " is-viewing" : ""}${inProgress ? " is-progress" : ""}`}
              onClick={() => onNavigate(stage.section)}
              aria-current={isViewing ? "step" : undefined}
              aria-label={`${stage.label}: ${stage.complete ? "completed" : inProgress ? "in progress" : isCurrent ? "next step" : "upcoming"}`}
            >
              <span className="project-journey-marker">
                {stage.complete ? <Check size={13} /> : inProgress ? <Icon size={13} /> : isCurrent ? <Icon size={13} /> : <Circle size={11} />}
              </span>
              <span className="project-journey-copy">
                <span className="project-journey-step-label">{stage.label}</span>
                <span className="project-journey-step-detail">{stage.detail}</span>
              </span>
              {index < stages.length - 1 ? <span className="project-journey-connector" aria-hidden="true" /> : null}
              <span className="project-journey-state">{stage.complete ? "Done" : inProgress ? "In progress" : isCurrent ? "Next" : "Later"}</span>
            </button>
          );
        })}
      </div>
      <div className="project-journey-foot">
        <span>You can revisit any stage. Approved changes are reviewed first and saved as a new version.</span>
        <button type="button" onClick={() => onNavigate(stages[currentIndex]?.section ?? "Tasks & Progress")}>Open next stage <ArrowRight size={12} /></button>
      </div>
    </section>
  );
}
