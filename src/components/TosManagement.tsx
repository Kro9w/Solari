import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileJson2, Info, Upload, X } from "lucide-react";
import { Taxonomy, validateTaxonomy } from "../services/tosService";

const CONFIG_URL = "/data/tos/lle-tos-v1.txt";

type RegistryEntry = { taxonomy: Taxonomy; filename: string; active: boolean; sourceRevision: string; uploaded?: boolean };

function sourceNotes(taxonomy: Taxonomy) {
  return taxonomy.subjects.flatMap((subject) => {
    if (subject.competencies.length === 0) {
      return [{ kind: "info", text: `${subject.name}: the source TOS does not provide a competency-level breakdown.` }];
    }
    if (subject.competency_allocation_status === "inconsistent_source") {
      const sum = subject.competencies.reduce((n, item) => n + item.question_allocation, 0);
      return [{ kind: "warning", text: `${subject.name}: source competency allocations total ${sum}, while the subject allocation is ${subject.question_allocation}. This is documented in the source TOS.` }];
    }
    return [];
  });
}

export default function TosManagement() {
  const [entry, setEntry] = useState<RegistryEntry | null>(null);
  const [selected, setSelected] = useState<File | null>(null);
  const [preview, setPreview] = useState<Taxonomy | null>(null);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [detail, setDetail] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(CONFIG_URL).then(async (response) => {
      if (!response.ok) throw new Error("Could not load the bundled TOS configuration.");
      const taxonomy = validateTaxonomy(JSON.parse(await response.text()));
      setEntry({ taxonomy, filename: "lle-tos-v1.txt", active: true, sourceRevision: "2021–2024" });
    }).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load bundled TOS."));
  }, []);

  const inspectFile = async (file?: File) => {
    setSelected(null); setPreview(null); setError("");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".txt") && !file.name.toLowerCase().endsWith(".json")) {
      setError("Choose a JSON-formatted .txt or .json file."); return;
    }
    setSelected(file);
    try {
      const taxonomy = validateTaxonomy(JSON.parse(await file.text()));
      setPreview(taxonomy);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The selected file could not be validated.");
    }
  };

  const toggle = (id: string) => setExpanded((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);
  const display = detail ? entry?.taxonomy : preview;
  const notes = display ? sourceNotes(display) : [];
  const registryNotes = entry ? sourceNotes(entry.taxonomy) : [];

  return <section className="tos-admin fade-in">
    <div className="tos-heading-row">
      <div><div className="dash-section-label">Dynamic Examination Taxonomy System</div><h2 className="tos-title">TOS Management</h2><p className="tos-intro">Review the active examination specification and inspect a configuration before it is registered.</p></div>
      <button className="dash-btn-primary tos-upload-trigger" onClick={() => { setDetail(false); document.getElementById("tos-upload")?.scrollIntoView({ behavior: "smooth", block: "center" }); }}> <Upload size={15} /> Upload configuration</button>
    </div>

    <div className="tos-registry-header"><h3 className="tos-section-title">Configuration registry</h3><span className="tos-local-label"><Info size={14}/> Local configuration registry</span></div>
    {entry ? <article className="tos-registry-card">
      <div className="tos-registry-main"><div className="tos-file-icon"><FileJson2 size={20}/></div><div><div className="tos-name-line"><h4>{entry.taxonomy.metadata.name}</h4><span className="tos-badge active">Active</span></div><div className="tos-meta-line">Deployment version <b>v1 · {entry.taxonomy.metadata.version}</b><span>·</span> Source revision <b>{entry.sourceRevision}</b></div></div></div>
      <div className="tos-metrics"><div><b>{entry.taxonomy.subjects.length}</b><span>Subjects</span></div><div><b>{entry.taxonomy.metadata.total_questions}</b><span>Questions</span></div><div><b>{registryNotes.length}</b><span>Source notes</span></div></div>
      <div className="tos-card-footer"><span className="tos-status"><CheckCircle2 size={15}/> Validated configuration</span><button className="dash-btn-ghost" onClick={() => { setDetail(true); setExpanded([]); }}>View version details</button></div>
    </article> : <div className="dash-panel">Loading bundled configuration…</div>}

    {detail && entry && <section className="tos-detail dash-panel">
      <div className="tos-detail-head"><div><div className="dash-section-label">Version details · Active configuration</div><h3>{entry.taxonomy.metadata.name}</h3></div><button className="tos-icon-button" aria-label="Close details" onClick={() => setDetail(false)}><X size={18}/></button></div>
      <p className="tos-description">{entry.taxonomy.metadata.description} · Deployment version {entry.taxonomy.metadata.version} · Source revision {entry.sourceRevision} · Schema {entry.taxonomy.schema_version}</p>
      <ValidationNotes notes={notes} valid />
      <TaxonomyTree taxonomy={entry.taxonomy} expanded={expanded} toggle={toggle}/>
    </section>}

    <section className="tos-upload-section" id="tos-upload">
      <div className="tos-section-heading"><div><h3 className="tos-section-title">Inspect a configuration</h3><p>Select a JSON-formatted configuration to preview and validate it in this browser.</p></div><span className="tos-not-connected">Registration not connected</span></div>
      <div className={`tos-dropzone${dragging ? " dragging" : ""}`} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(e) => { e.preventDefault(); setDragging(false); void inspectFile(e.dataTransfer.files[0]); }}>
        <Upload size={21}/><strong>Drop a configuration file here</strong><span>JSON content in .txt or .json format · Maximum size depends on browser memory</span>
        <button className="dash-btn-ghost" type="button" onClick={() => inputRef.current?.click()}>Choose file</button>
        <input ref={inputRef} id="tos-upload" type="file" accept=".txt,.json,application/json,text/plain" hidden onChange={(e) => void inspectFile(e.target.files?.[0])}/>
      </div>
      {selected && <div className="tos-selected-file"><FileJson2 size={17}/><div><b>{selected.name}</b><span>{selected.size.toLocaleString()} bytes</span></div><button className="tos-icon-button" aria-label="Remove selected file" onClick={() => { setSelected(null); setPreview(null); setError(""); if (inputRef.current) inputRef.current.value = ""; }}><X size={17}/></button></div>}
      {error && <div className="tos-message error"><AlertCircle size={17}/>{error}</div>}
      {preview && !error && <>
        <div className="tos-message success"><CheckCircle2 size={17}/>Valid JSON and supported taxonomy structure. Preview only; this file has not been uploaded or registered.</div>
        <div className="tos-preview dash-panel"><div className="tos-detail-head"><div><div className="dash-section-label">Configuration preview</div><h3>{preview.metadata.name}</h3></div><span className="tos-badge preview">Preview</span></div>
          <div className="tos-preview-summary"><div><span>Version</span><b>{preview.metadata.version}</b></div><div><span>Source revision</span><b>{preview.metadata.effective_date || "Not specified in file"}</b></div><div><span>Subjects</span><b>{preview.subjects.length}</b></div><div><span>Declared questions</span><b>{preview.metadata.total_questions}</b></div></div>
          <ValidationNotes notes={sourceNotes(preview)} valid />
          <TaxonomyTree taxonomy={preview} expanded={expanded} toggle={toggle}/>
          <div className="tos-actions-note"><Info size={15}/>Registration and activation are unavailable here. Uploading a file does not change the active configuration.</div>
        </div>
      </>}
    </section>
  </section>;
}

function ValidationNotes({ notes, valid }: { notes: { kind: string; text: string }[]; valid: boolean }) {
  return <div className="tos-validation"><div className="tos-validation-title"><CheckCircle2 size={17}/><b>{valid ? "Structure valid" : "Validation needed"}</b><span>Required fields · IDs · references · topic and subtopic allocations · total allocation</span></div>
    {notes.length === 0 ? <div className="tos-note info"><Info size={15}/>No source allocation notes for this configuration.</div> : notes.map((note, i) => <div className={`tos-note ${note.kind}`} key={i}>{note.kind === "warning" ? <AlertCircle size={15}/> : <Info size={15}/>}<span>{note.text}</span></div>)}
  </div>;
}

function TaxonomyTree({ taxonomy, expanded, toggle }: { taxonomy: Taxonomy; expanded: string[]; toggle: (id: string) => void }) {
  return <div className="tos-tree"><h4>Subject and allocation breakdown</h4>{taxonomy.subjects.map((subject) => <details className="tos-subject" key={subject.id}>
    <summary><span>{subject.name}</span><b>{subject.question_allocation} questions</b></summary>
    <div className="tos-topics">{subject.topics.map((topic) => <div className="tos-topic" key={topic.id}><button className="tos-topic-toggle" onClick={() => toggle(topic.id)} aria-expanded={expanded.includes(topic.id)}><span>{expanded.includes(topic.id) ? "−" : "+"}</span>{topic.name}<b>{topic.question_allocation}</b></button>
      {expanded.includes(topic.id) && <div className="tos-subtopics">{topic.subtopics.map((subtopic) => <div key={subtopic.id}><span>{subtopic.name}</span><b>{subtopic.question_allocation}</b></div>)}</div>}</div>)}
      <div className="tos-competencies"><b>Competencies</b>{subject.competencies.length ? <div className="tos-competency-list">{subject.competencies.map((c) => <div key={c.id}><span>{c.name}</span><b>{c.question_allocation}</b></div>)}</div> : <span className="tos-muted">No competency-level breakdown in the source.</span>}</div>
    </div>
  </details>)}</div>;
}
