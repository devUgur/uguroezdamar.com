import { Block, Notice, Page } from "@/src/ui/parts";
import type { AuditEntry, Organization } from "../types";
import { Audit } from "./Audit";
import { InstanceRow } from "./InstanceRow";
import { NewRole } from "./NewRole";
import { RoleRow } from "./RoleRow";

interface OrganizationPageProps {
  organization: Organization | null;
  audit: AuditEntry[];
  canManage: boolean;
  error: string | null;
}

/** /settings/organization: who works here, with which role, and what was changed about it. */
export function OrganizationPage({ organization, audit, canManage, error }: OrganizationPageProps) {
  return (
    <Page title="Team" intro="Wer im Office arbeitet und in welcher Rolle. Rollen beschreiben Verantwortung; ausführbar wird ein Mitarbeiter erst durch eine Laufzeit im Code. Was ein Mitarbeiter ohne dich darf, steht unter Berechtigungen.">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {canManage ? null : <Notice>Ändern darf nur der Owner.</Notice>}
      {organization ? (
        <>
          <Block title={`Mitarbeiter (${organization.instances.filter((instance) => instance.active).length} aktiv)`} hint="Modell, Denkaufwand, Schrittgrenze und Budget stellst du beim Mitarbeiter im Büro ein.">
            <ul className="grid gap-3 @3xl:grid-cols-2">
              {organization.instances.map((instance) => (
                <InstanceRow key={instance.id} instance={instance} role={organization.roles.find((role) => role.id === instance.roleId)?.name ?? null} canManage={canManage} />
              ))}
            </ul>
          </Block>
          {organization.departments.map((department) => (
            <Block key={department.id} title={department.name} hint={department.purpose}>
              <ul className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-card/60">
                {organization.roles
                  .filter((role) => role.departmentId === department.id)
                  .map((role) => (
                    <RoleRow key={role.id} role={role} canManage={canManage} />
                  ))}
              </ul>
            </Block>
          ))}
          {canManage ? (
            <Block title="Rollenprofil ergänzen" hint="Ein neues Profil bleibt geplant, bis eine passende Laufzeit geprüft und registriert ist.">
              <NewRole departments={organization.departments} />
            </Block>
          ) : null}
          {audit.length ? (
            <Block title="Änderungsprotokoll" hint="Die letzten 50 Änderungen.">
              <Audit entries={audit} />
            </Block>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}
