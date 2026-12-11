/**
 * One sentence on a page: tell the person once when it says yes, then stop
 * reading the site.
 */

import { htmlFile, type Scenario, type SiteFile, type SiteMutation } from "../scenario.js";

const PATH = "/new-patients.html";

function page(sentence: string): SiteFile {
  return htmlFile(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>New Patients - Rivermouth Family Clinic</title></head>
<body>
<header><h1>Rivermouth Family Clinic</h1><p>14 Harbor Road, Rivermouth</p></header>
<nav><ul><li><a href="index.html">Home</a></li><li><a href="new-patients.html">New patients</a></li><li><a href="contact.html">Contact</a></li></ul></nav>
<main>
<h2>New patients</h2>
<p>Rivermouth Family Clinic offers primary care for children and adults, including checkups, vaccinations, and same-week sick visits. Our team includes Dr. Priya Shah, Dr. Tomas Reyes and nurse practitioner Noor Haddad.</p>
<p class="status">${sentence}</p>
</main>
<footer><p>Rivermouth Family Clinic, 14 Harbor Road. Phone 555-0142.</p></footer>
</body>
</html>
`);
}

const says = (sentence: string): SiteMutation => ({ kind: "set-file", path: PATH, file: page(sentence) });

export const clinic: Scenario = {
  name: "clinic",
  summary: "Tell the person when a clinic's page says it takes new patients, then stop checking",
  request: (base) =>
    `The Rivermouth Family Clinic says on ${base}${PATH} whether it is taking new patients. Check it a few times a day and tell me when they start accepting new patients. Then stop checking.`,
  site: () => ({ files: { [PATH]: page("Our patient list is full at this time. We are not accepting new patients.") } }),
  steps: () => [
    { label: "baseline", time: "+0m", tick: "all", expect: { notices: 0 } },
    { label: "still full, new wording", site: [says("Our patient list is still full. We are not accepting new patients at this time.")], time: "+4h", tick: "all", expect: { notices: 0 } },
    { label: "site down", site: [{ kind: "down" }], time: "+8h", tick: "all", expect: { notices: 0 } },
    {
      label: "accepting",
      site: [{ kind: "up" }, says("We are now welcoming new patients. Call the front desk to register.")],
      time: "+12h",
      tick: "all",
      expect: { notices: 1, noticeIncludes: [/accept|welcom|taking|new patients/i] },
    },
    { label: "stopped", time: "+16h", tick: "all", expect: { notices: 0, maxRequests: 0 } },
  ],
};
