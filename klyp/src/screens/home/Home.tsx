import { useEffect, useMemo, useState } from 'react';
import { Copy, FolderOpen, Film, History, MoreHorizontal, Pencil, Plus, Search, Settings, Trash2, X } from 'lucide-react';
import { useAuth } from '../../store/auth';
import { session, useLibrary } from '../../store/library';
import { useUI } from '../../store/ui';
import { formatBytes, formatDuration, timeAgo } from '../../lib/util';
import { ActionSheet, Confirm, Modal } from '../../components/ui/Overlay';
import { Button, cx, IconButton, Spinner, Wordmark } from '../../components/ui/primitives';
import { NewProjectSheet } from './NewProjectSheet';
import { SettingsSheet } from './SettingsSheet';
import { ProfileSheet, Avatar } from './ProfileSheet';
import { pendingImport, pickFiles } from '../../lib/pwa';
import { ACCEPT } from '../../lib/formats';
import { db } from '../../lib/db';
import type { ProjectSummary } from '../../types/project';

function ProjectCard({ p, onOpen, onMenu }: { p: ProjectSummary; onOpen: () => void; onMenu: () => void }) {
  const portrait = p.height > p.width;
  return (
    <div className="group relative">
      <button onClick={onOpen} className="block w-full text-left" aria-label={`Open ${p.name}`}>
        <div className="relative aspect-[4/5] overflow-hidden rounded-lg bg-ink-850 ring-1 ring-inset ring-white/[0.04] transition-[box-shadow] group-hover:ring-white/10">
          {p.thumbnail ? (
            <img src={p.thumbnail} alt="" className={cx('absolute inset-0 h-full w-full', portrait ? 'object-cover' : 'object-contain')} draggable={false} />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center text-fg-faint">
              <Film size={22} strokeWidth={1.5} />
            </div>
          )}
          <span className="tnum absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-2xs font-medium text-fg">{formatDuration(p.duration)}</span>
        </div>
        <div className="mt-2 pr-8">
          <div className="truncate text-sm font-medium text-fg">{p.name}</div>
          <div className="mt-0.5 text-2xs text-fg-faint">
            {timeAgo(p.updatedAt)} · {p.width}×{p.height}
          </div>
        </div>
      </button>
      <IconButton icon={MoreHorizontal} label="Project options" onClick={onMenu} size={32} iconSize={18} className="absolute -right-1 bottom-0 text-fg-muted" />
    </div>
  );
}

export function Home() {
  const user = useAuth((s) => s.user)!;
  const { projects, loading, load, remove, rename, duplicate, create } = useLibrary();
  const go = useUI((s) => s.go);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<ProjectSummary | null>(null);
  const [renaming, setRenaming] = useState<ProjectSummary | null>(null);
  const [renameText, setRenameText] = useState('');
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [usage, setUsage] = useState<string | null>(null);
  const [orphan, setOrphan] = useState(() => session.orphan());

  useEffect(() => {
    void load(user.uid);
    db.estimate().then((e) => e?.usage && setUsage(formatBytes(e.usage)));
  }, [user.uid, load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : projects;
  }, [projects, query]);

  const recovered = orphan && projects.find((p) => p.id === orphan.projectId);

  const importMedia = async () => {
    const files = await pickFiles(ACCEPT);
    if (!files.length) return;
    const n = projects.filter((p) => /^Untitled/.test(p.name)).length + 1;
    const p = await create(`Untitled ${n}`, 1080, 1920, Number(localStorage.getItem('klyp.fps')) || 30);
    pendingImport.files = files;
    go({ name: 'editor', projectId: p.id });
  };

  return (
    <div className="flex h-full flex-col bg-ink-950 pt-safe">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-1 px-4">
        {searching ? (
          <div className="flex flex-1 items-center gap-2 rounded-lg bg-ink-850 px-3">
            <Search size={16} className="text-fg-faint" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects"
              className="h-10 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-faint"
            />
            <IconButton
              icon={X}
              label="Close search"
              size={32}
              iconSize={16}
              onClick={() => {
                setSearching(false);
                setQuery('');
              }}
            />
          </div>
        ) : (
          <>
            <Wordmark size={20} />
            <div className="flex-1" />
            <IconButton icon={Search} label="Search projects" onClick={() => setSearching(true)} />
            <IconButton icon={Settings} label="Settings" onClick={() => setSettingsOpen(true)} />
            <button onClick={() => setProfileOpen(true)} className="ml-1 rounded-full" aria-label="Account">
              <Avatar user={user} size={32} />
            </button>
          </>
        )}
      </header>

      <main className="thin-scroll flex-1 overflow-y-auto px-4 pb-safe">
        <div className="mx-auto max-w-5xl">
          {/* Primary actions */}
          <section className="mt-2 grid grid-cols-2 gap-2.5">
            <button
              onClick={() => setNewOpen(true)}
              className="group relative flex h-[76px] items-center gap-3 overflow-hidden rounded-xl bg-ink-850 px-4 text-left ring-1 ring-inset ring-white/[0.04] transition-colors hover:bg-ink-800"
            >
              <span className="absolute inset-y-0 left-0 w-[3px] bg-volt" />
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-volt text-white">
                <Plus size={20} strokeWidth={2.2} />
              </span>
              <span>
                <span className="block text-sm font-semibold">New project</span>
                <span className="block text-2xs text-fg-faint">Pick a format</span>
              </span>
            </button>
            <button
              onClick={importMedia}
              className="flex h-[76px] items-center gap-3 rounded-xl bg-ink-850 px-4 text-left ring-1 ring-inset ring-white/[0.04] transition-colors hover:bg-ink-800"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink-700 text-fg">
                <FolderOpen size={19} strokeWidth={1.8} />
              </span>
              <span>
                <span className="block text-sm font-semibold">Import media</span>
                <span className="block text-2xs text-fg-faint">Start from clips</span>
              </span>
            </button>
          </section>

          {recovered && (
            <section className="mt-3 flex items-center gap-3 rounded-xl border border-volt/25 bg-volt/[0.07] px-3.5 py-3">
              <History size={18} className="shrink-0 text-volt-ink" />
              <div className="min-w-0 flex-1 text-xs">
                <div className="font-medium text-fg">Session recovered</div>
                <div className="truncate text-fg-muted">“{recovered.name}” was still open when KLYP closed. Every change was autosaved.</div>
              </div>
              <Button size="sm" variant="primary" onClick={() => go({ name: 'editor', projectId: recovered.id })}>
                Resume
              </Button>
              <IconButton
                icon={X}
                label="Dismiss"
                size={28}
                iconSize={14}
                onClick={() => {
                  session.end();
                  setOrphan(null);
                }}
              />
            </section>
          )}

          <section className="mt-7">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-[15px] font-semibold">{query ? 'Results' : 'Recent projects'}</h2>
              <span className="tnum text-2xs text-fg-faint">{filtered.length ? `${filtered.length} project${filtered.length > 1 ? 's' : ''}` : ''}</span>
            </div>
            {loading ? (
              <div className="flex h-40 items-center justify-center text-fg-faint">
                <Spinner />
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center rounded-xl border border-dashed border-ink-700 px-6 py-12 text-center">
                <Film size={26} strokeWidth={1.4} className="text-fg-faint" />
                <p className="mt-3 text-sm font-medium">{query ? 'No projects match' : 'No projects yet'}</p>
                <p className="mt-1 max-w-[260px] text-xs text-fg-muted">
                  {query ? 'Try a different name.' : 'Start a new project or import clips from your camera roll.'}
                </p>
                {!query && (
                  <Button variant="primary" size="sm" icon={Plus} className="mt-4" onClick={() => setNewOpen(true)}>
                    New project
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {filtered.map((p) => (
                  <ProjectCard key={p.id} p={p} onOpen={() => go({ name: 'editor', projectId: p.id })} onMenu={() => setMenuFor(p)} />
                ))}
              </div>
            )}
          </section>

          <footer className="mb-6 mt-10 text-center text-2xs text-fg-faint">
            {usage ? `${usage} used on this device · ` : ''}KLYP 0.1 · Autosave on
          </footer>
        </div>
      </main>

      <NewProjectSheet open={newOpen} onClose={() => setNewOpen(false)} />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <ProfileSheet open={profileOpen} onClose={() => setProfileOpen(false)} />

      <ActionSheet
        open={!!menuFor}
        onClose={() => setMenuFor(null)}
        title={menuFor?.name}
        actions={[
          { label: 'Open', icon: FolderOpen, onSelect: () => menuFor && go({ name: 'editor', projectId: menuFor.id }) },
          {
            label: 'Rename',
            icon: Pencil,
            onSelect: () => {
              setRenameText(menuFor!.name);
              setRenaming(menuFor);
            },
          },
          { label: 'Duplicate', icon: Copy, onSelect: () => menuFor && duplicate(menuFor.id) },
          { label: 'Delete', icon: Trash2, danger: true, onSelect: () => setDeleting(menuFor) },
        ]}
      />
      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename project">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renaming) void rename(renaming.id, renameText);
            setRenaming(null);
          }}
        >
          <input
            autoFocus
            value={renameText}
            onChange={(e) => setRenameText(e.target.value)}
            className="h-11 w-full rounded-lg bg-ink-800 px-3 text-sm outline-none ring-volt focus:ring-1"
            maxLength={80}
          />
          <Button variant="primary" className="mt-3 w-full" type="submit">
            Save
          </Button>
        </form>
      </Modal>
      <Confirm
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete project?"
        body={`“${deleting?.name}” will be removed from this device. Imported media stays in your library until you clear unused media in Settings.`}
        confirm="Delete"
        danger
        onConfirm={() => deleting && remove(deleting.id)}
      />
    </div>
  );
}
