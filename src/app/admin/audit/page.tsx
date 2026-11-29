import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/auth-server";
import { can } from "@/lib/domain/access";
import { listAudit } from "@/lib/services/admin";
import { badge, card, muted } from "@/components/prose";

export const dynamic = "force-dynamic";
export const metadata = { title: "Audit log" };

export default async function AuditPage() {
  const actor = await requireActor();
  // The audit log is organization-wide, so it is limited to member managers.
  if (!can(actor.role, "member:manage")) redirect("/dashboard");
  const entries = await listAudit(actor, 200);

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <Link className="text-sm text-muted hover:text-accent" href="/admin">
          ← Teaching
        </Link>
        <p className={badge}>Audit</p>
        <h1 className="text-3xl font-black tracking-tight">Audit log</h1>
        <p className={muted}>
          Every privileged action in this organization, newest first. Entries are append-only and never edited.
        </p>
      </header>

      <section aria-labelledby="entries-heading" className={`${card} space-y-3`}>
        <h2 id="entries-heading" className="text-xl font-bold">
          Recent activity ({entries.length})
        </h2>
        {entries.length === 0 ? (
          <p className={muted}>Nothing recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="py-2">When</th>
                  <th className="py-2">Actor</th>
                  <th className="py-2">Action</th>
                  <th className="py-2">Entity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2 whitespace-nowrap">{entry.createdAt.toLocaleString()}</td>
                    <td className="py-2">
                      <span className="font-medium">{entry.actor.name}</span>
                      <span className={`${muted} block text-xs`}>{entry.actor.email}</span>
                    </td>
                    <td className="py-2 font-mono text-xs">{entry.action}</td>
                    <td className="py-2">
                      <span className="text-xs">{entry.entity}</span>
                      <span className={`${muted} block text-xs`}>{entry.entityId}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
