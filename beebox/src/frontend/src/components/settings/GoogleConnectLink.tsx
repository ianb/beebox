/**
 * "Set up Google connection for <service> in Admin" link — rendered below the
 * error state of CalendarSection and DriveSection when Google auth hasn't
 * been established yet. `GoogleServiceProblem` is that error state.
 *
 * Both sections can be on screen at once, so the `bbx-` control address (see
 * lib/ui-scan) comes from the call site rather than being fixed here, and the
 * name says which service the link is for.
 */

import { Link, useParams } from "@tanstack/react-router";
import { href } from "../../lib/routing";
import { SYSTEM_CARD_PATHS } from "@shared/system-card-paths";
import { Notice } from "../ui/Notice";

export function GoogleConnectLink({ id, service }: { id: string; service: "Calendar" | "Drive" }) {
  const { boxSlug } = useParams({ strict: false });
  return (
    <div className="mt-3">
      <Link
        id={id}
        to={href(`/${boxSlug}/views/${SYSTEM_CARD_PATHS.admin}`)}
        className="text-sm text-primary hover:text-primary-dark underline"
      >
        Set up Google connection for {service} in Admin
      </Link>
    </div>
  );
}

/**
 * Why a Google section cannot load. The two refusals come from
 * `webapp/trpc/google-service.ts`: FORBIDDEN is the box's `googleServices`
 * switch, PRECONDITION_FAILED a missing Google connection. Their server
 * messages are written for the agent and name config files, secret names and
 * commands, so the page says each in its own words; the server log keeps the
 * detail. Anything else (Google refused a request) shows its message.
 */
export function googleProblemText(error: { message: string; data?: { code?: string } | null }, service: "Calendar" | "Drive"): string {
  const code = error.data?.code;
  if (code === "FORBIDDEN") return `${service} is turned off for this box. Turn it on under Google services in Admin.`;
  if (code === "PRECONDITION_FAILED") return "This box is not connected to Google. Google services in Admin shows what is missing.";
  return error.message;
}

export function GoogleServiceProblem({ error, id, service }: {
  error: { message: string; data?: { code?: string } | null };
  id: string;
  service: "Calendar" | "Drive";
}) {
  return (
    <>
      <Notice tone="warning">{googleProblemText(error, service)}</Notice>
      <GoogleConnectLink id={id} service={service} />
    </>
  );
}
