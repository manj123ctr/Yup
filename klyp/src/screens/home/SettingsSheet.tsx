import { useEffect, useState } from 'react';
import { Download, HardDrive, Trash2 } from 'lucide-react';
import { Confirm, Modal } from '../../components/ui/Overlay';
import { Button, Label, Segmented } from '../../components/ui/primitives';
import { useEditor, type PreviewQuality } from '../../store/editor';
import { useAuth } from '../../store/auth';
import { db } from '../../lib/db';
import { formatBytes } from '../../lib/util';
import { pwa } from '../../lib/pwa';
import { toast } from '../../store/ui';

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const quality = useEditor((s) => s.previewQuality);
  const setQuality = useEditor((s) => s.setPreviewQuality);
  const user = useAuth((s) => s.user);
  const [fps, setFps] = useState<number>(() => Number(localStorage.getItem('klyp.fps')) || 30);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [canInstall, setCanInstall] = useState(pwa.canInstall());
  const [confirmClear, setConfirmClear] = useState(false);

  const refresh = () => db.estimate().then((e) => e && setStorage({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  useEffect(() => {
    if (open) void refresh();
    return pwa.subscribe(() => setCanInstall(pwa.canInstall()));
  }, [open]);

  const clearUnused = async () => {
    if (!user) return;
    const used = new Set<string>();
    for (const s of await db.listProjects(user.uid)) {
      const p = await db.getProject(s.id);
      p?.timeline.clips.forEach((c) => c.assetId && used.add(c.assetId));
      p?.media?.forEach((id) => used.add(id));
    }
    const { releaseMedia } = await import('../../lib/media');
    let freed = 0;
    let count = 0;
    for (const a of await db.listAssets(user.uid)) {
      if (!used.has(a.id)) {
        freed += a.size;
        count++;
        releaseMedia(a.id);
        await db.deleteAsset(a.id);
      }
    }
    toast(count ? `Removed ${count} unused file${count > 1 ? 's' : ''} (${formatBytes(freed)})` : 'No unused media to remove', 'success');
    void refresh();
  };

  return (
    <Modal open={open} onClose={onClose} title="Settings">
      <Label>Preview quality</Label>
      <Segmented<PreviewQuality>
        value={quality}
        onChange={setQuality}
        options={[
          { value: 'full', label: 'Full' },
          { value: 'balanced', label: 'Balanced' },
          { value: 'performance', label: 'Performance' },
        ]}
      />
      <p className="mb-5 mt-1.5 text-2xs text-fg-faint">Lower preview quality keeps playback smooth on older phones. Exports are always full quality.</p>

      <Label>Default frame rate</Label>
      <Segmented
        value={fps}
        onChange={(v) => {
          setFps(v);
          localStorage.setItem('klyp.fps', String(v));
        }}
        options={[
          { value: 24, label: '24' },
          { value: 30, label: '30' },
          { value: 60, label: '60' },
        ]}
        className="mb-5"
      />

      <Label>Storage</Label>
      <div className="mb-5 rounded-xl bg-ink-850 p-3">
        <div className="flex items-center gap-2 text-sm">
          <HardDrive size={16} className="text-fg-muted" />
          <span className="flex-1">On this device</span>
          <span className="tnum text-fg-muted">{storage ? `${formatBytes(storage.usage)} of ${formatBytes(storage.quota)}` : '—'}</span>
        </div>
        {storage && storage.quota > 0 && (
          <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-ink-700">
            <div className="h-full bg-volt" style={{ width: `${Math.min(100, (storage.usage / storage.quota) * 100)}%` }} />
          </div>
        )}
        <Button variant="ghost" size="sm" icon={Trash2} className="mt-2 -ml-2" onClick={() => setConfirmClear(true)}>
          Remove unused media
        </Button>
      </div>

      {!pwa.isStandalone() && (
        <>
          <Label>App</Label>
          {canInstall ? (
            <Button variant="secondary" icon={Download} className="mb-5 w-full" onClick={() => pwa.install()}>
              Install KLYP on this device
            </Button>
          ) : (
            <p className="mb-5 rounded-xl bg-ink-850 p-3 text-xs leading-relaxed text-fg-muted">
              {pwa.isIOS() ? 'To install: tap Share in Safari, then “Add to Home Screen”.' : 'To install: open your browser menu and choose “Install app” or “Add to Home screen”.'}
            </p>
          )}
        </>
      )}
      <p className="text-center text-2xs text-fg-faint">KLYP 0.1 · Projects autosave continuously and are restored after a crash.</p>
      <Confirm
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Remove unused media?"
        body="Files that aren't used by any of your projects will be deleted from this device."
        confirm="Remove"
        danger
        onConfirm={clearUnused}
      />
    </Modal>
  );
}
