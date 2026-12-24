import Link from "next/link";
import {
  ArrowDownRight, ArrowUpRight, Blocks, BookOpenText,
  Braces, Check, CheckCircle2, CircleDot, ClipboardCheck, Code2,
  FileCode2, GitBranch, Layers3, ListChecks, MoveUpRight, ScanSearch,
  Sparkles, TerminalSquare, Workflow
} from "lucide-react";

const steps = [
  { n: "01", title: "Bring the brief", body: "Start with a rough idea, a README, a product spec, or an existing GitHub repository. PromptForge gives your project a clear starting point.", icon: BookOpenText, color: "lilac" },
  { n: "02", title: "Shape the blueprint", body: "Turn the brief into requirements, architecture, a sensible stack, dependencies, and the decisions that need your attention before code begins.", icon: Layers3, color: "orange" },
  { n: "03", title: "Build in deliberate steps", body: "Get small, ordered coding prompts with file guidance, constraints, acceptance criteria, and verification instructions. Execute them in your coding tool.", icon: TerminalSquare, color: "blue" },
  { n: "04", title: "Track what is real", body: "Work through prerequisites, mark progress, and record verification outcomes. A task is not complete just because a prompt was generated.", icon: ClipboardCheck, color: "green" }
];

const deliverables = [
  { icon: ScanSearch, title: "A sharper project brief", text: "Requirements, user needs, scope boundaries, and unanswered questions." },
  { icon: Workflow, title: "A technical blueprint", text: "Architecture, stack recommendations, dependencies, and key trade-offs." },
  { icon: FileCode2, title: "Ordered coding prompts", text: "Atomic instructions with files, constraints, expected outcomes, and acceptance criteria." },
  { icon: ListChecks, title: "A build control sheet", text: "Phases, prerequisites, progress, and evidence-backed verification status." }
];

const faqs = [
  ["Does PromptForge write or run my code?", "No. PromptForge plans the work and prepares implementation prompts. You execute those prompts in Cursor, Claude Code, GitHub Copilot, or another coding environment. Repository execution and autonomous coding are not part of the current product scope."],
  ["Who is it built for?", "Developers, indie hackers, and small teams who use AI coding tools but want a more reliable way to plan, sequence, and verify the work."],
  ["What can I use as project input?", "A plain-language idea, README, product specification, project overview, or an existing GitHub repository. You can combine sources as the workflow develops."],
  ["How is this different from a prompt generator?", "A prompt generator gives you text. PromptForge organizes the entire build: requirements, architecture, dependencies, ordered tasks, prerequisites, acceptance criteria, and progress."],
  ["Does it guarantee the generated plan is correct?", "No. Recommendations need review against your actual constraints. PromptForge should make assumptions and gaps visible, not present an AI-generated plan as unquestionable engineering truth."]
] as const;

function BrandMark() {
  return <span className="pf-mark" aria-hidden="true"><span /><span /><span /><span /></span>;
}

export default function LandingPage() {
  return (
    <main className="landing-page">
      <div className="landing-grain" aria-hidden="true" />
      <header className="landing-nav wrap">
        <Link href="/" className="landing-brand" aria-label="PromptForge home"><BrandMark /><span>promptforge</span><sup>®</sup></Link>
        <nav aria-label="Main navigation" className="landing-links">
          <a href="#how-it-works">How it works</a>
          <a href="#what-you-get">What you get</a>
          <a href="#faq">FAQ</a>
        </nav>
        <Link href="/app" className="nav-cta">Open workspace <ArrowUpRight size={15} /></Link>
      </header>

      <section className="hero wrap">
        <div className="hero-copy">
          <div className="issue-line"><span className="issue-dot" /> THE BUILD PLAN FOR AI-ASSISTED SOFTWARE</div>
          <h1>Good software<br />starts <em>before</em> the<br /><span className="hero-highlight">first prompt.</span></h1>
          <p className="hero-lede">PromptForge turns your software idea into a reviewed technical blueprint and a sequence of focused coding prompts — so you can build with AI without losing the plot.</p>
          <div className="hero-actions"><Link href="/app" className="button-ink">Plan a project <ArrowUpRight size={16} /></Link><a href="#how-it-works" className="text-action">See how it works <ArrowDownRight size={16} /></a></div>
          <div className="hero-proof"><span><Check size={13} /> Clear scope before code</span><span><Check size={13} /> One step at a time</span><span><Check size={13} /> You stay in control</span></div>
        </div>
        <div className="hero-art" aria-label="Illustration of a project plan moving from brief to architecture to coding tasks">
          <div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" />
          <div className="art-stamp">FIELD<br />NOTES<br /><b>PF—01</b></div>
          <div className="art-board">
            <div className="board-top"><span><i /> PROJECT BLUEPRINT</span><span>REV. 01</span></div>
            <div className="board-title">From idea<br />to <em>buildable.</em></div>
            <div className="board-flow">
              <div className="flow-node node-brief"><BookOpenText size={15} /><span>THE BRIEF</span><b>What are we making?</b></div>
              <div className="flow-connector"><span /></div>
              <div className="flow-node node-arch"><Layers3 size={15} /><span>THE BLUEPRINT</span><b>How should it work?</b></div>
              <div className="flow-connector"><span /></div>
              <div className="flow-node node-build"><TerminalSquare size={15} /><span>THE BUILD QUEUE</span><b>What happens next?</b></div>
            </div>
            <div className="board-foot"><span>PLAN / REVIEW / BUILD</span><span>01 — 04</span></div>
          </div>
          <div className="art-note note-left"><span className="note-spark">✳</span><b>Less guessing.</b><small>More intentional building.</small></div>
          <div className="art-note note-right"><span className="note-check"><Check size={13} /></span><b>Human reviewed</b><small>Not blindly generated.</small></div>
          <span className="art-coordinate">06° 27′ N / 03° 24′ E</span>
        </div>
      </section>

      <div className="ticker" aria-label="Product principles"><div className="ticker-inner"><span>THINK BEFORE YOU SHIP</span><b>✳</b><span>ARCHITECTURE WITH INTENT</span><b>✳</b><span>SMALLER PROMPTS, BETTER BUILDS</span><b>✳</b><span>PROGRESS YOU CAN VERIFY</span><b>✳</b><span>THINK BEFORE YOU SHIP</span><b>✳</b></div></div>

      <section className="intro-section wrap" id="what-it-does">
        <div className="section-kicker">01 / THE IDEA</div>
        <div className="intro-grid"><h2>AI can write the code.<br /><span>Who is planning the build?</span></h2><div className="intro-copy"><p>AI coding tools are fast. But when requirements are fuzzy, architecture is improvised, and tasks are too large, speed turns into rework.</p><p><strong>PromptForge is the planning and control layer around your AI coding workflow.</strong> It helps you decide what to build, how to structure it, and what to ask your coding assistant to do next.</p><div className="scope-note"><CircleDot size={14} /><span><b>Important distinction</b> — PromptForge does not replace your coding tool. It gives that tool a better plan to follow.</span></div></div></div>
      </section>

      <section className="steps-section" id="how-it-works"><div className="wrap"><div className="section-heading"><div><div className="section-kicker">02 / THE METHOD</div><h2>Four moves.<br /><em>One coherent build.</em></h2></div><p>From the first rough thought to the next verified task. Your project stays understandable at every stage.</p></div><div className="steps-grid">{steps.map(({ n, title, body, icon: Icon, color }) => <article className={`step-card ${color}`} key={n}><div className="step-card-top"><span>{n} / 04</span><Icon size={19} strokeWidth={1.7} /></div><div className="step-rule" /><h3>{title}</h3><p>{body}</p><span className="step-arrow"><ArrowUpRight size={15} /></span></article>)}</div></div></section>

      <section className="deliver-section wrap" id="what-you-get"><div className="section-kicker">03 / THE OUTPUT</div><div className="deliver-heading"><h2>Not another wall<br />of generated text.</h2><p>A useful project plan is made of things you can inspect, challenge, and act on. Here is what PromptForge is designed to produce.</p></div><div className="deliver-grid">{deliverables.map(({ icon: Icon, title, text }, i) => <article className="deliver-item" key={title}><div className="deliver-icon"><Icon size={19} /></div><div><span className="deliver-index">0{i + 1}</span><h3>{title}</h3><p>{text}</p></div><MoveUpRight size={16} className="deliver-arrow" /></article>)}</div></section>

      <section className="prompt-section"><div className="wrap prompt-layout"><div className="prompt-copy"><div className="section-kicker">04 / THE PROMPT STANDARD</div><h2>Small enough<br />to execute.<br /><em>Specific enough<br />to trust.</em></h2><p>Each coding prompt is designed to carry its own context. No vague “build the whole app” instructions. No hidden assumptions about what done means.</p><Link href="/app" className="button-paper">Start a project <ArrowUpRight size={15} /></Link></div><div className="prompt-sheet"><div className="sheet-head"><span><Braces size={14} /> PROMPT / 003</span><span className="sheet-status">READY TO REVIEW</span></div><div className="sheet-title">Implement document upload validation</div><p className="sheet-description">Validate incoming documents at the API boundary and keep private files private by default.</p><div className="sheet-block"><span>OBJECTIVE</span><p>Accept supported document formats, reject unsafe or oversized files, and return actionable validation errors.</p></div><div className="sheet-columns"><div className="sheet-block"><span>CONSTRAINTS</span><ul><li>Server-side validation</li><li>Bound file size</li><li>Private by default</li></ul></div><div className="sheet-block"><span>ACCEPTANCE</span><ul><li>Invalid type rejected</li><li>Oversize rejected</li><li>Tests cover edge cases</li></ul></div></div><div className="sheet-footer"><span><GitBranch size={12} /> DEPENDS ON / 002</span><span><CheckCircle2 size={13} /> VERIFICATION REQUIRED</span></div><div className="sheet-margin">PF / WORK ORDER</div></div></div></section>

      <section className="audience-section wrap"><div className="audience-sticker">MADE FOR<br /><b>BUILDERS</b></div><div><div className="section-kicker">05 / WHO IT IS FOR</div><h2>For people building<br />real things with AI.</h2><p>Indie developers, technical founders, and small teams who want AI-assisted development to feel more like engineering and less like improvisation.</p></div><div className="audience-list"><span><Code2 size={15} /> Indie developers</span><span><Blocks size={15} /> Small product teams</span><span><Sparkles size={15} /> AI-native builders</span></div></section>

      <section className="faq-section" id="faq"><div className="wrap faq-layout"><div><div className="section-kicker">06 / GOOD QUESTIONS</div><h2>Before you<br /><em>get building.</em></h2><p>Clear expectations make better products. Here is what PromptForge is — and what it is not.</p></div><div className="faq-list">{faqs.map(([question, answer]) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div></div></section>

      <section className="final-cta wrap"><div className="cta-scribble">✳</div><div className="section-kicker">YOUR NEXT BUILD STARTS HERE</div><h2>Make a plan.<br /><em>Then make it real.</em></h2><p>Bring the idea. Leave with a clearer path from first decision to finished software.</p><Link href="/app" className="button-ink">Open PromptForge <ArrowUpRight size={16} /></Link><span className="cta-footnote">A planning workspace for developers who care how things are built.</span></section>

      <footer className="landing-footer"><div className="wrap footer-inner"><Link href="/" className="landing-brand"><BrandMark /><span>promptforge</span><sup>®</sup></Link><span>PLAN WITH INTENT. BUILD WITH CLARITY.</span><Link href="/app">Workspace <ArrowUpRight size={13} /></Link><small>© {new Date().getFullYear()} PromptForge</small></div></footer>
    </main>
  );
}
