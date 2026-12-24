import React, { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { NexBillBrand } from './NexBillBrand';

interface DesktopTitleBarProps {
  title?: string;
}

export const DesktopTitleBar: React.FC<DesktopTitleBarProps> = ({
  title = 'NexBill Retail OS',
}) => {
  const [reloading, setReloading] = useState(false);
  const isDesktop =
    typeof window !== 'undefined' && Boolean(window.nexbillDesktop?.isDesktopApp);

  if (!isDesktop) return null;

  const handleDesktopRefresh = () => {
    setReloading(true);
    if (window.nexbillDesktop?.reloadApp) {
      void window.nexbillDesktop.reloadApp().finally(() => setReloading(false));
    } else {
      window.location.reload();
    }
  };

  return (
    <div
      className="titlebar-drag relative z-[60] flex h-9 w-full shrink-0 items-center justify-between bg-[#FAF6F0] px-4 pr-40 text-[11px] font-medium text-[#47526B] select-none border-b border-[#EBE3D8]"
      role="banner"
    >
      <div className="flex items-center gap-2.5">
        <NexBillBrand variant="icon" theme="light" size="sm" className="scale-75 origin-left" />
        <span className="font-semibold tracking-tight text-[#0A1428]">{title}</span>
        <button
          type="button"
          onClick={handleDesktopRefresh}
          aria-label="Refresh"
          className="titlebar-nodrag inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#EBE3D8] bg-white text-[#C2440F] hover:border-[#C2440F] hover:bg-[#FFF4EC] transition-all cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${reloading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      <span aria-hidden="true" />
    </div>
  );
};
