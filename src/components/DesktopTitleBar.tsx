import React from 'react';
import { NexBillBrand } from './NexBillBrand';

interface DesktopTitleBarProps {
  title?: string;
}

export const DesktopTitleBar: React.FC<DesktopTitleBarProps> = ({
  title = 'NexBill Retail OS',
}) => {
  const isDesktop =
    typeof window !== 'undefined' && Boolean(window.nexbillDesktop?.isDesktopApp);

  if (!isDesktop) return null;

  return (
    <div
      className="titlebar-drag relative z-[60] flex h-9 w-full shrink-0 items-center justify-between bg-[#071226] px-4 pr-36 text-[11px] font-medium text-[#d7e0ef] select-none border-b border-white/8"
      role="banner"
    >
      <div className="flex items-center gap-2.5">
        <NexBillBrand variant="icon" theme="dark" size="sm" className="scale-75 origin-left" />
        <span className="font-semibold tracking-tight text-white/95">{title}</span>
      </div>
      <span className="hidden sm:inline font-mono-num text-[10px] tracking-wide text-[#889bbf]">
        F11 · Fullscreen
      </span>
    </div>
  );
};
