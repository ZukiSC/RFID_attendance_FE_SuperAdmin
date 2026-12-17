import { useEffect, useRef, useState } from 'react';
import { UserAvatar } from '../common/DefaultAvatar';
import { Camera, GraduationCap, LogOut, Shield } from 'lucide-react';
import { useAuth } from '../../features/auth';
import { toast } from '../../context';
import { adminService } from '../../services/adminService';
import packageJson from '../../../package.json';
import { DeleteConfirmationModal } from '../common/DeleteConfirmationModal';
import { ImageCropModal } from '../common/ImageCropModal';
import hawiWavingImg from '../../assets/illustrations/Hawi Waving.png';

export function UtilityRail() {
  const { user, logout, refreshUser } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isSignOutConfirmOpen, setIsSignOutConfirmOpen] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const toggle = () => setIsOpen(open => !open);

  const handleAvatarFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpe?g|png|webp)$/i.test(file.type)) {
      toast.error('Please select a JPG, PNG, or WebP image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setIsOpen(false);
        setCropImageSrc(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmAvatarCrop = async (croppedBase64: string) => {
    if (!user?.id) return;
    setIsUploadingAvatar(true);
    try {
      await adminService.uploadAdminAvatar(user.id, croppedBase64);
      await refreshUser();
      setCropImageSrc(null);
      toast.success('Profile photo updated.');
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || 'Failed to update profile photo.');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Close when clicking outside both the bubble and the rail
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        bubbleRef.current &&
        !bubbleRef.current.contains(target) &&
        railRef.current &&
        !railRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <>
      {/* Floating Rail in bottom-left */}
      <aside
        ref={railRef}
        aria-label="Quick actions"
        className="fixed bottom-8 left-12 z-40 hidden flex-col items-center gap-2.5 md:flex"
      >
        {/* Manage Academic Terms Button */}
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            window.dispatchEvent(new CustomEvent('presnt:open-academic-terms-drawer'));
          }}
          aria-label="Manage Academic Terms"
          title="Manage School Year & Semesters"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-[#756883] hover:text-[#7026B7] hover:border-[#7026B7]/40 active:scale-90 active:translate-y-[1px] transition-all cursor-pointer"
        >
          <GraduationCap className="h-4 w-4" />
        </button>

        {/* Manage Admins Button */}
        <button
          type="button"
          onClick={() => {
            setIsOpen(false);
            window.dispatchEvent(new CustomEvent('presnt:open-admins-drawer'));
          }}
          aria-label="Manage Admins"
          title="Manage Admins"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-[#756883] hover:text-[#7026B7] hover:border-[#7026B7]/40 active:scale-90 active:translate-y-[1px] transition-all cursor-pointer"
        >
          <Shield className="h-4 w-4" />
        </button>

        {/* Account Avatar Button */}
        <button
          type="button"
          onClick={toggle}
          aria-label="Account profile"
          title={user?.name || 'Account'}
          className={`flex h-8 w-8 items-center justify-center overflow-hidden rounded-full border border-slate-200 transition-all cursor-pointer active:scale-90 active:translate-y-[1px] ${
            isOpen
              ? 'ring-2 ring-brand-600 ring-offset-2'
              : 'hover:ring-2 hover:ring-brand-300'
          }`}
        >
          <UserAvatar src={user?.avatar_url} alt={user?.name || 'Account'} className="h-full w-full" />
        </button>
      </aside>

      {/* Account popover */}
      {isOpen && (
        <div
          ref={bubbleRef}
          role="region"
          aria-label="Quick actions bubble"
          className="fixed bottom-7 left-[92px] z-50 w-[270px] rounded-2xl border border-slate-200/90 bg-white p-3 shadow-xl shadow-[#24133F]/10 animate-in fade-in zoom-in-95 duration-150 text-[#24133F]"
        >
          <div className="space-y-2">
            {/* Header with Avatar, Name, Email */}
              <div className="flex items-center gap-2.5 min-w-0 pb-2.5 border-b border-slate-100">
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  title="Change profile photo"
                  aria-label="Change profile photo"
                  className="group relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-[#7026B7]"
                >
                  <UserAvatar src={user?.avatar_url} alt={user?.name || 'Administrator'} className="h-9 w-9" />
                  <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                    <Camera className="h-4 w-4 text-white" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-bold text-[#24133F] truncate">{user?.name || 'Administrator'}</p>
                    <span className="shrink-0 inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] font-bold bg-[#F4EFFB] text-[#7026B7] border border-[#E9D5FF]/60">
                      Super Admin
                    </span>
                  </div>
                  <p className="text-[11px] text-[#756883] truncate mt-0.5">{user?.email}</p>
                </div>
              </div>

            {/* Sign Out Action Row */}
              <button
                type="button"
                onClick={() => setIsSignOutConfirmOpen(true)}
                className="flex w-full items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50/80 active:scale-[0.98] transition-all cursor-pointer group"
              >
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-100/60 text-rose-600 group-hover:bg-rose-100 transition-colors">
                  <LogOut className="h-3.5 w-3.5" />
                </div>
                <span>Sign out</span>
              </button>

            <div className="flex items-center justify-between border-t border-slate-100 px-2 pt-2 text-[10px] font-medium text-[#9B8EAE]">
              <span>Presnt Super Admin</span>
              <span className="font-mono font-semibold">v{packageJson.version}</span>
            </div>
          </div>

          {/* Pointer tail pointing left directly at the active trigger button */}
          <div className="absolute -left-1.5 bottom-3.5 h-3 w-3 rotate-45 border-b border-l border-slate-200/90 bg-white pointer-events-none" />
        </div>
      )}

      {/* Hidden Avatar File Input */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleAvatarFileSelected}
      />

      {/* Profile Photo Crop & Rotate Modal */}
      <ImageCropModal
        isOpen={Boolean(cropImageSrc)}
        onClose={() => {
          if (!isUploadingAvatar) setCropImageSrc(null);
        }}
        imageSrc={cropImageSrc}
        onConfirmCrop={handleConfirmAvatarCrop}
        isSaving={isUploadingAvatar}
      />

      {/* Sign Out Confirmation Modal */}
      <DeleteConfirmationModal
        isOpen={isSignOutConfirmOpen}
        onClose={() => setIsSignOutConfirmOpen(false)}
        onConfirm={() => {
          setIsSignOutConfirmOpen(false);
          setIsOpen(false);
          logout();
        }}
        title="Sign Out Confirmation"
        description="Are you sure you want to sign out of your account? You will need to log back in to access the system."
        confirmLabel="Sign Out"
        cancelLabel="Cancel"
        illustration={hawiWavingImg}
        confirmIcon={<LogOut className="h-3.5 w-3.5" />}
        variant="brand"
      />
    </>
  );
}
