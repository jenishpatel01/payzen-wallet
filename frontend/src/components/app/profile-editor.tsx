"use client";

import { useRef, useState } from "react";
import { Camera, Check, Palette, Trash2 } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/primitives";
import { AvatarCropper } from "@/components/app/avatar-cropper";
import { initialsOf, useProfile } from "@/lib/store/profile";
import { useWallet } from "@/lib/store/wallet";
import { ImageError, loadImage } from "@/lib/image";
import { AVATAR_PRESETS, isPreset, PRESET_KEYS, type AvatarPreset } from "@/lib/avatar-presets";
import { BACKEND_ENABLED, errorMessage } from "@/lib/api/client";
import { usersApi } from "@/lib/api/endpoints";
import { toast } from "@/lib/store/toast";
import { cn } from "@/lib/utils";

/** Draws an avatar: the picture, a built-in avatar with initials, or initials on obsidian. */
export function AvatarImage({ src, preset, name, size, className, alt }: { src: string | null; preset: AvatarPreset | null; name: string; size: number; className?: string; alt?: string }) {
  const p = preset ? AVATAR_PRESETS[preset] : null;
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-obsidian font-semibold tracking-snug text-mint", className)}
      style={{ width: size, height: size, fontSize: size * 0.34, ...(p && !src ? { backgroundImage: `linear-gradient(135deg, ${p.from}, ${p.to})`, color: p.ink } : {}) }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={alt ?? `${name} profile photo`} className="size-full object-cover" draggable={false} />
      ) : (
        // Drawn as decoration (CSS content): the button around the avatar carries the name.
        <span aria-hidden data-initials={initialsOf(name)} className="before:content-[attr(data-initials)]" />
      )}
    </span>
  );
}

/** The signed-in person's avatar. */
export function ProfileAvatar({ size = 40, className }: { size?: number; className?: string }) {
  const avatar = useProfile((s) => s.avatar);
  const preset = useProfile((s) => s.avatarPreset);
  const name = useProfile((s) => s.name);
  return <AvatarImage src={avatar} preset={isPreset(preset) ? preset : null} name={name} size={size} className={className} />;
}

export function ProfileEditorSheet() {
  const open = useProfile((s) => s.editorOpen);
  const close = useProfile((s) => s.closeEditor);
  return (
    <Sheet
      open={open}
      onClose={close}
      title="Edit profile"
      description={BACKEND_ENABLED ? "Shown on your payment identity and around the app. Saved to your PAYZEN account." : "Shown on your payment identity and around the app. Saved on this device only."}
    >
      {/* Keyed so the form resets from the saved profile every time it opens */}
      {open && <EditorForm onDone={close} />}
    </Sheet>
  );
}

type Photo = { src: string | null; preset: AvatarPreset | null };

function EditorForm({ onDone }: { onDone: () => void }) {
  const saved = useProfile();
  const username = useWallet((s) => s.username);
  const [name, setName] = useState(saved.name);
  const [email, setEmail] = useState(saved.email);
  const [bio, setBio] = useState(saved.bio);
  const [location, setLocation] = useState(saved.location);
  const [photo, setPhoto] = useState<Photo>({ src: saved.avatar, preset: isPreset(saved.avatarPreset) ? saved.avatarPreset : null });
  const [cropping, setCropping] = useState<{ img: HTMLImageElement; url: string } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    try {
      setCropping(await loadImage(file));
    } catch (e) {
      setPhotoError(e instanceof ImageError ? e.message : "Couldn't use that image.");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const endCrop = (dataUrl?: string) => {
    if (cropping) URL.revokeObjectURL(cropping.url);
    setCropping(null);
    if (dataUrl) setPhoto({ src: dataUrl, preset: null });
  };

  /** Live mode: sends only what changed about the picture. */
  const savePhoto = async () => {
    const before: Photo = { src: saved.avatar, preset: isPreset(saved.avatarPreset) ? saved.avatarPreset : null };
    if (photo.src?.startsWith("data:")) return usersApi.uploadAvatar(photo.src.slice(photo.src.indexOf(",") + 1), "image/jpeg");
    if (photo.preset && photo.preset !== before.preset) return usersApi.setAvatarPreset(photo.preset);
    if (!photo.src && !photo.preset && (before.src || before.preset)) return usersApi.removeAvatar();
    return { avatarUrl: before.src, avatarPreset: before.preset };
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Your name can't be empty.";
    if (!BACKEND_ENABLED && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = "Enter a valid email address.";
    setErrors(next);
    if (Object.keys(next).length) return;
    let pic = photo;
    if (BACKEND_ENABLED) {
      setBusy(true);
      try {
        const r = await savePhoto();
        pic = { src: r.avatarUrl, preset: isPreset(r.avatarPreset) ? r.avatarPreset : null };
      } catch (err) {
        setBusy(false);
        setPhotoError(errorMessage(err));
        return;
      }
      setBusy(false);
    }
    saved.save({ name: name.trim(), email: BACKEND_ENABLED ? saved.email : email.trim(), bio: bio.trim(), location: location.trim(), avatar: pic.src, avatarPreset: pic.preset });
    toast.success("Profile updated");
    onDone();
  };

  if (cropping) return <AvatarCropper img={cropping.img} onCancel={() => endCrop()} onDone={endCrop} />;

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-5" noValidate>
      <div className="flex items-center gap-4">
        <AvatarImage src={photo.src} preset={photo.preset} name={name} size={96} className="text-[32px] ring-4 ring-white" alt="Profile photo preview" />
        <div className="min-w-0">
          <input ref={fileRef} id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" leading={<Camera />} onClick={() => fileRef.current?.click()}>
              {photo.src ? "Change photo" : "Upload photo"}
            </Button>
            <Button type="button" size="sm" variant="soft" leading={<Palette />} aria-expanded={choosing} onClick={() => setChoosing((v) => !v)}>
              Choose avatar
            </Button>
            {(photo.src || photo.preset) && (
              <Button type="button" size="sm" variant="ghost" leading={<Trash2 />} onClick={() => setPhoto({ src: null, preset: null })}>
                Remove
              </Button>
            )}
          </div>
          <p className="mt-2 text-[12px] text-ink-muted">
            PNG, JPG, WebP or GIF up to 5 MB. You can crop it to a square.{" "}
            {BACKEND_ENABLED ? "PAYZEN stores a 512 × 512 copy without location or camera details." : "It stays on this device."}
          </p>
          {photoError && (
            <p role="alert" className="mt-1 text-[12.5px] text-danger">
              {photoError}
            </p>
          )}
        </div>
      </div>

      {choosing && (
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-ink-soft">Built-in avatars</legend>
          <div className="grid grid-cols-6 gap-2">
            {PRESET_KEYS.map((key) => {
              const selected = photo.preset === key && !photo.src;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`${AVATAR_PRESETS[key].label} avatar`}
                  onClick={() => setPhoto({ src: null, preset: key })}
                  className={cn("relative grid place-items-center rounded-full outline-none ring-offset-2 focus-visible:ring-2 focus-visible:ring-emerald", selected && "ring-2 ring-emerald")}
                >
                  <AvatarImage src={null} preset={key} name={name} size={44} />
                  {selected && <Check aria-hidden className="absolute -right-0.5 -top-0.5 size-4 rounded-full bg-emerald p-0.5 text-white" />}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <Field label="Display name" htmlFor="pf-edit-name" error={errors.name}>
        <Input id="pf-edit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" aria-invalid={!!errors.name} />
      </Field>
      {BACKEND_ENABLED ? (
        <p className="text-[13px] text-ink-muted">
          Email: <span className="text-ink">{saved.email}</span>. Change it in Settings → Account; it needs a code sent to the new address.
        </p>
      ) : (
        <Field label="Email" htmlFor="pf-edit-email" error={errors.email} hint="Used for security notices only.">
          <Input id="pf-edit-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-invalid={!!errors.email} />
        </Field>
      )}
      <Field label="About you" htmlFor="pf-edit-bio" hint={`${bio.length}/140`}>
        <Textarea id="pf-edit-bio" value={bio} onChange={(e) => setBio(e.target.value.slice(0, 140))} placeholder="A short line people see on your profile" />
      </Field>
      <Field label="Location" htmlFor="pf-edit-loc">
        <Input id="pf-edit-loc" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={40} autoComplete="country-name" />
      </Field>
      <p className="rounded-2xl bg-mist px-4 py-3 text-[13px] text-ink-soft">
        Your payment username is <span className="font-medium text-ink">@{username}</span>. Change it from Payments → Identity.
      </p>
      <div className="flex gap-2 pt-1">
        <Button type="button" variant="soft" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" loading={busy}>
          Save profile
        </Button>
      </div>
    </form>
  );
}
