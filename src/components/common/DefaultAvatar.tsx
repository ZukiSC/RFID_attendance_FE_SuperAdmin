import { useEffect, useId, useState } from 'react';
import { cn } from '../../utils/cn';

export interface DefaultAvatarProps {
  className?: string;
}

export function DefaultAvatar({ className = 'h-8 w-8' }: DefaultAvatarProps) {
  const clipId = useId();
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={cn('shrink-0 rounded-full select-none', className)}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="50" cy="50" r="50" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width="100" height="100" fill="#EFE5FA" />
        <circle cx="50" cy="39" r="17" fill="#8B49CC" />
        <circle cx="50" cy="94" r="34" fill="#8B49CC" />
      </g>
    </svg>
  );
}

export interface StudentAvatarProps {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
}

/**
 * Renders a student avatar image with automatic single retry (for transient storage hiccups)
 * and graceful fallback to DefaultAvatar so broken-image icons never appear.
 */
export function StudentAvatar({
  src,
  alt,
  className = 'h-8 w-8',
  imgClassName,
}: StudentAvatarProps) {
  const [retryCount, setRetryCount] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setRetryCount(0);
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <DefaultAvatar className={className} />;
  }

  const effectiveSrc =
    retryCount === 0 ? src : `${src}${src.includes('?') ? '&' : '?'}r=${retryCount}`;

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (retryCount < 1) {
          setTimeout(() => setRetryCount((c) => c + 1), 400);
        } else {
          setFailed(true);
        }
      }}
      className={cn(
        'shrink-0 rounded-full object-cover border border-brand-200/50 shadow-xs',
        className,
        imgClassName
      )}
    />
  );
}

/**
 * General circular avatar component for both students and admins/officers.
 * Renders the real profile picture with single retry and falls back to DefaultAvatar.
 */
export const UserAvatar = StudentAvatar;
export type UserAvatarProps = StudentAvatarProps;
