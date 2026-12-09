import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2, Upload } from 'lucide-react';
import api, { assetUrl, getErrorMessage } from '../services/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { Alert, Avatar, Button, Modal } from './ui/index.js';
import { IMAGE_TYPES, prepareImage } from '../utils/images.js';

/**
 * Pick, preview and upload a profile photo or library logo (stored in Supabase Storage by the API).
 * Shows a preview before uploading, upload progress, and success/error messages.
 *
 *   <ImageUploadDialog open onClose uploadUrl="/auth/me/avatar" removeUrl="/auth/me/avatar" field="avatar"
 *     currentUrl={user.avatar} name={user.name} onDone={(data) => ...} />
 */
export default function ImageUploadDialog({
  open,
  onClose,
  title = 'Profile photo',
  description = 'JPG, PNG or WEBP. Large photos are resized automatically (max 2 MB).',
  uploadUrl,
  removeUrl,
  field = 'avatar',
  currentUrl,
  name,
  shape = 'round',
  keepTransparency = false,
  onDone,
}) {
  const toast = useToast();
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [progress, setProgress] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setFile(null);
      setProgress(null);
      setError('');
    }
  }, [open]);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const uploading = progress !== null;
  const busy = uploading || removing || preparing;

  const choose = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setError('');
    setPreparing(true);
    try {
      setFile(await prepareImage(picked, { keepTransparency }));
    } catch (err) {
      setFile(null);
      setError(err.message);
    } finally {
      setPreparing(false);
    }
  };

  const upload = async () => {
    if (!file) return;
    const body = new FormData();
    body.append(field, file);
    const controller = new AbortController();
    abortRef.current = controller;
    setError('');
    setProgress(0);
    try {
      const { data } = await api.put(uploadUrl, body, {
        signal: controller.signal,
        timeout: 120000, // slow mobile connections
        onUploadProgress: (e) => e.total && setProgress(Math.min(99, Math.round((e.loaded / e.total) * 100))),
      });
      setProgress(100);
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(getErrorMessage(err, 'Upload failed. Your current image was not changed.'));
    } finally {
      setProgress(null);
      abortRef.current = null;
    }
  };

  const remove = async () => {
    setRemoving(true);
    setError('');
    try {
      const { data } = await api.delete(removeUrl);
      toast.success(data.message);
      onDone?.(data.data);
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  const shown = preview || assetUrl(currentUrl);
  const frame = shape === 'round' ? 'rounded-full' : 'rounded-xl';

  return (
    <Modal
      open={open}
      onClose={() => {
        abortRef.current?.abort();
        onClose();
      }}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          {removeUrl && currentUrl && !file && (
            <Button variant="danger-outline" icon={Trash2} onClick={remove} loading={removing} disabled={busy} className="mr-auto">
              Remove
            </Button>
          )}
          <Button variant="secondary" onClick={() => (file ? setFile(null) : onClose())} disabled={removing}>
            {file ? 'Choose another' : 'Cancel'}
          </Button>
          <Button icon={Upload} onClick={upload} loading={uploading} disabled={!file || busy}>
            {uploading ? `Uploading ${progress}%` : 'Upload'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col items-center gap-4">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={`group relative flex size-36 items-center justify-center overflow-hidden border border-slate-200 bg-slate-50 ${frame} focus-visible:outline-2 focus-visible:outline-primary`}
          aria-label="Choose an image"
        >
          {shown ? (
            <img src={shown} alt={preview ? 'Preview' : title} className="size-full object-cover" />
          ) : shape === 'round' ? (
            <Avatar name={name} size="xl" />
          ) : (
            <ImagePlus className="size-8 text-slate-300" />
          )}
          <span className="absolute inset-x-0 bottom-0 bg-slate-900/55 py-1 text-xs font-medium text-white opacity-0 transition group-hover:opacity-100">
            {preparing ? 'Preparing...' : 'Choose image'}
          </span>
        </button>
        <input ref={inputRef} type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" onChange={choose} />

        {preview ? (
          <p className="text-sm text-slate-600">Preview. Click Upload to save it{currentUrl ? ' (the old image will be replaced)' : ''}.</p>
        ) : (
          <Button variant="secondary" size="sm" icon={ImagePlus} onClick={() => inputRef.current?.click()} loading={preparing}>
            {currentUrl ? 'Choose a new image' : 'Choose an image'}
          </Button>
        )}

        {uploading && (
          <div className="w-full" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}
        {error && (
          <Alert tone="error" className="w-full">
            {error}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
