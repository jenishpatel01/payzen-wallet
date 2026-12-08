"use client";

import { useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/primitives";
import { initialsOf, useProfile } from "@/lib/store/profile";
import { useWallet } from "@/lib/store/wallet";
import { fileToAvatar, ImageError } from "@/lib/image";
import { toast } from "@/lib/store/toast";
import { cn } from "@/lib/utils";

/** Profile photo: the uploaded image, or the person's initials on obsidian. */
export function ProfileAvatar({ size = 40, className }: { size?: number; className?: string }) {
  const avatar = useProfile((s) => s.avatar);
  const name = useProfile((s) => s.name);
  return (
    <span
      className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-obsidian font-semibold tracking-snug text-mint", className)}
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatar} alt={`${name} profile photo`} className="size-full object-cover" draggable={false} />
      ) : (
        // Drawn as decoration (CSS content), like the photo: the button around the avatar carries the name.
        <span aria-hidden data-initials={initialsOf(name)} className="before:content-[attr(data-initials)]" />
      )}
    </span>
  );
}

export function ProfileEditorSheet() {
  const open = useProfile((s) => s.editorOpen);
  const close = useProfile((s) => s.closeEditor);
  return (
    <Sheet open={open} onClose={close} title="Edit profile" description="Shown on your payment identity and around the app. Saved on this device only.">
      {/* Keyed so the form resets from the saved profile every time it opens */}
      {open && <EditorForm onDone={close} />}
    </Sheet>
  );
}

function EditorForm({ onDone }: { onDone: () => void }) {
  const saved = useProfile();
  const username = useWallet((s) => s.username);
  const [name, setName] = useState(saved.name);
  const [email, setEmail] = useState(saved.email);
  const [bio, setBio] = useState(saved.bio);
  const [location, setLocation] = useState(saved.location);
  const [avatar, setAvatar] = useState<string | null>(saved.avatar);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setPhotoError(null);
    try {
      setAvatar(await fileToAvatar(file));
    } catch (e) {
      setPhotoError(e instanceof ImageError ? e.message : "Couldn't use that image.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = "Your name can't be empty.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) next.email = "Enter a valid email address.";
    setErrors(next);
    if (Object.keys(next).length) return;
    saved.save({ name: name.trim(), email: email.trim(), bio: bio.trim(), location: location.trim(), avatar });
    toast.success("Profile updated");
    onDone();
  };

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="flex items-center gap-4">
        <span className="relative inline-grid size-24 shrink-0 place-items-center overflow-hidden rounded-full bg-obsidian text-[32px] font-semibold text-mint ring-4 ring-white">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="Profile photo preview" className="size-full object-cover" />
          ) : (
            <span aria-hidden>{initialsOf(name)}</span>
          )}
        </span>
        <div className="min-w-0">
          <input ref={fileRef} id="avatar-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" leading={<Camera />} loading={busy} onClick={() => fileRef.current?.click()}>
              {avatar ? "Change photo" : "Upload photo"}
            </Button>
            {avatar && (
              <Button type="button" size="sm" variant="ghost" leading={<Trash2 />} onClick={() => setAvatar(null)}>
                Remove
              </Button>
            )}
          </div>
          <p className="mt-2 text-[12px] text-ink-muted">PNG, JPG, WebP or GIF up to 5 MB. It&apos;s cropped to a square and stays on this device.</p>
          {photoError && (
            <p role="alert" className="mt-1 text-[12.5px] text-danger">
              {photoError}
            </p>
          )}
        </div>
      </div>

      <Field label="Display name" htmlFor="pf-edit-name" error={errors.name}>
        <Input id="pf-edit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" aria-invalid={!!errors.name} />
      </Field>
      <Field label="Email" htmlFor="pf-edit-email" error={errors.email} hint="Used for security notices only.">
        <Input id="pf-edit-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" aria-invalid={!!errors.email} />
      </Field>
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
        <Button type="submit" className="flex-1">
          Save profile
        </Button>
      </div>
    </form>
  );
}
