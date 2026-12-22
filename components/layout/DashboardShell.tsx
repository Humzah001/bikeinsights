"use client";

import { createContext, useContext, useState } from "react";
import { SessionIdleGuard } from "@/components/auth/SessionIdleGuard";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { TenantPreferencesProvider } from "@/components/tenant/TenantPreferencesProvider";
import type { AppModule } from "@/lib/modules";

const SidebarContext = createContext<{
  sidebarOpen: boolean;
  setSidebarOpen: (v: boolean) => void;
}>({ sidebarOpen: false, setSidebarOpen: () => {} });

export function useSidebar() {
  return useContext(SidebarContext);
}

export function DashboardShell({
  children,
  showPlatformAdmin,
  modules,
  isOwner,
}: {
  children: React.ReactNode;
  showPlatformAdmin?: boolean;
  modules: AppModule[];
  isOwner: boolean;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  return (
    <SidebarContext.Provider value={{ sidebarOpen, setSidebarOpen }}>
      <SessionIdleGuard />
      <div className="flex min-h-screen">
        <Sidebar showPlatformAdmin={showPlatformAdmin} modules={modules} isOwner={isOwner} />
        {/* Mobile overlay when sidebar is open */}
        <button
          type="button"
          aria-label="Close menu"
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          style={{ display: sidebarOpen ? "block" : "none" }}
          onClick={() => setSidebarOpen(false)}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header modules={modules} />
          <main className="flex-1 overflow-auto p-4 md:p-6">
            <TenantPreferencesProvider>{children}</TenantPreferencesProvider>
          </main>
        </div>
      </div>
    </SidebarContext.Provider>
  );
}
