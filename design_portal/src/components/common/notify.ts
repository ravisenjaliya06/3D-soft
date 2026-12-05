import { CustomToast } from '@/components/3dmodel/utils/CustomToast';
import React from 'react';
import { toast } from 'react-toastify';

/**
 * In-app message (replaces the browser's alert() popup).
 * Same look as the other app toasts; the same message is never stacked twice.
 */
export function notify(message: string, appearance: 'error' | 'success' = 'error') {
  if (typeof window === 'undefined') return;
  toast(React.createElement(CustomToast, { appearance, message }), {
    position: 'top-right',
    toastId: message,
    containerId: 'global',
    className:
      '!overflow-hidden !rounded-[0.75rem] !border !border-[var(--primary-color)] !bg-white !p-0',
    style: { padding: 0, minHeight: 'auto' },
  });
}
