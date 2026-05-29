import { SITE_URL, SUPPORT_EMAIL, marketingCanonical } from '../components/public/publicNavLinks.js'

/** @typedef {{ heading: string, paragraphs?: string[], list?: string[] }} GuideSection */
/** @typedef {{ question: string, answer: string }} FaqItem */

export const PUBLIC_PAGES = {
  howItWorks: {
    slug: 'how-it-works',
    h1: 'How QT33 works',
    title: 'How QT33 Works — Step-by-Step Substation Workflow',
    description:
      'Learn how QT33 handles login, substation setup, daily log register, interruptions, registers, monthly reports, backup, and connected vs offline use.',
    canonical: marketingCanonical('how-it-works'),
    sections: /** @type {GuideSection[]} */ ([
      {
        heading: 'Overview: what QT33 does every day',
        paragraphs: [
          'QT33 is a digital record system for 33 KV substation operators. It replaces scattered notebooks and inconsistent Excel sheets with validated screens for the Daily Log Register (DLR), feeder interruptions, battery checks, faults, maintenance, charge handover, and monthly reports. Whether you use the connected web workspace, the Connected Android app with cloud sync, or the Offline Android app that stores everything on the device, the daily workflow is the same: set up your substation once, enter operational data each shift, review saved records, and produce month-end outputs for the office.',
          'This guide walks through the full lifecycle from first login to PDF export and backup. Read it once when you adopt QT33, then share the Operator Guide with shift staff for day-to-day habits.',
        ],
      },
      {
        heading: '1. Login, roles, and offline use',
        paragraphs: [
          'In connected mode, an administrator creates your user account and assigns one or more substations. You sign in at qt33.in/login with email or username and password through Firebase Authentication. Your role (main admin, substation admin, or operator) controls which menus appear and whether you can manage users, masters, or only operational entry.',
          'The QT33 Offline Android app does not require login for daily work: a single operator profile stores all data locally on the phone or tablet. Use offline mode when internet is unreliable or when your office policy allows only on-device storage. Connected and offline products share the same field names so operators can move between them with minimal retraining.',
        ],
        list: [
          'Connected web: best for desk review, user management, and multi-operator sync.',
          'Connected Android: same data as web, suited for field rounds with sync when online.',
          'Offline Android: no cloud account required; backup files are your responsibility.',
        ],
      },
      {
        heading: '2. Substation and feeder setup (masters)',
        paragraphs: [
          'Before the first DLR entry, complete masters for your assigned substation. This includes organizational hierarchy (division, sub-division, section), substation identity, feeders, power transformers, employees, and the report footer text that prints on monthly sheets. Masters drive every dropdown in the app: you cannot pick a feeder that does not belong to the substation, which prevents many cross-substation mistakes.',
          'Substation admins usually maintain masters; operators should verify feeder names and transformer tags match the yard nameplates. If a new feeder is commissioned mid-month, add it in masters before entering readings for that feeder.',
        ],
      },
      {
        heading: '3. Daily Log Register (DLR) entry',
        paragraphs: [
          'Each operational date, open the Daily Log module and confirm the date and substation at the top of the screen. Enter hourly readings in the chart: demand, energy where applicable, and feeder-wise kWh or ampere values according to your office format. QT33 stores a substation snapshot with each save so auditors can see which feeder list was active on that date.',
          'Complete the full shift span your office expects (typically 24 hourly slots or the intervals defined locally). Partial charts are visible in saved-record review but monthly reports may flag incomplete hours—finish corrections on the same operational date before running month-end reports.',
        ],
      },
      {
        heading: '4. Interruption entry (LS, BD, EF, OC)',
        paragraphs: [
          'Record feeder interruptions with from-time, to-time, type, and remarks. QT33 calculates duration and rolls interruption minutes into monthly interruption summaries. Use the correct type codes your circle uses (load shedding, breakdown, emergency fault, over-current trip, etc.) so classification reports match official registers.',
          'If an interruption spans midnight, follow your local SOP: either split across two operational dates or record as one event per office rule, but stay consistent all month.',
        ],
      },
      {
        heading: '5. Battery, fault, and maintenance registers',
        paragraphs: [
          'Battery register: log bank voltage, charger status, specific gravity or cell checks as per your checklist, and remarks when a bank is under maintenance. Fault register: capture feeder, fault type, cause, restoration time, and duration for the printable fault sheet. Maintenance register: tie work to equipment or bays, describe work done, staff involved, and status (open/closed).',
          'These registers run in parallel with DLR—they do not replace interruption minutes on the DLR sheet unless your procedure says so. Operators should enter faults and maintenance on the same day the event occurred.',
        ],
      },
      {
        heading: '6. Charge handover between shifts',
        paragraphs: [
          'At shift change, document outgoing and incoming operator names, pending work, open faults, and acknowledgements. Handover notes reduce disputes about who saw an alarm first and what was left for the next shift. Review the previous shift handover at the start of your own shift before entering new DLR readings.',
        ],
      },
      {
        heading: '7. Monthly reports, PDF, and print',
        paragraphs: [
          'Report Center builds monthly outputs: consumption summaries, min/max demand, interruption totals, energy balance, feeder load trend, abnormal consumption flags, and data completeness indicators. Select month and substation, preview the layout, then print or export PDF/CSV when numbers match your manual checks.',
          'Print layouts strip navigation and advertisements so office submission copies are clean. The month-end pack assembles multiple sheets in one workflow for submission to subdivision or circle offices.',
        ],
      },
      {
        heading: '8. Backup, export, and import',
        paragraphs: [
          'Connected mode relies on cloud sync; admins should still export periodic backups from masters or data tools where available. Offline Android stores data in local database—use Export Backup from settings on a fixed schedule (weekly or before phone replacement) and store the file in a safe folder or email per office IT policy.',
          'Import restores from a previously exported backup file. Always import on a test device first if you are unsure. Never delete local data until import succeeds and you verify record counts.',
        ],
      },
      {
        heading: '9. Connected vs offline workflow summary',
        paragraphs: [
          'Connected workflow: login → sync pulls latest masters and records → enter daily data → sync uploads → admins audit → monthly reports from centralized data. Offline workflow: open app → enter daily data locally → export backup file → optional manual transfer to desk for reporting. Choose connected when multiple operators and admins must see the same substation in real time; choose offline when policy or connectivity demands local-only storage.',
        ],
        list: [
          'Same modules in both products: DLR, interruptions, battery, faults, maintenance, handover, reports.',
          'Connected requires internet for sign-in and sync; offline works without internet after install.',
          'Account deletion applies to connected accounts; offline data is removed when you clear app storage or uninstall.',
        ],
      },
    ]),
  },

  operatorGuide: {
    slug: 'operator-guide',
    h1: 'Operator guide',
    title: 'QT33 Operator Guide — Daily Work at 33 KV Substations',
    description:
      'Practical guide for Indian utility substation operators: DLR hourly readings, feeder entries, interruptions, shift handover, validation tips, monthly reports, and backup safety.',
    canonical: marketingCanonical('operator-guide'),
    sections: /** @type {GuideSection[]} */ ([
      {
        heading: 'Who this guide is for',
        paragraphs: [
          'This guide is written for 33 KV substation operators, line staff, and shift in-charges who enter daily operational evidence in QT33. Language is kept simple on purpose—Marathi or Hindi terms used in the yard can be spoken in handover even when the app labels are in English. If you are a new operator, read this once with your senior, then keep the Daily Log screen open during the shift.',
        ],
      },
      {
        heading: 'What to enter every day (minimum checklist)',
        list: [
          'Confirm operational date and substation on every module before typing.',
          'DLR hourly readings for the full shift span your office requires.',
          'Feeder-wise kWh or ampere entries where the chart asks for them.',
          'All interruptions with correct from/to time and type (LS/BD/EF/OC as applicable).',
          'Battery log if your checklist says daily (voltage, charger, remarks).',
          'Any fault, trip, or emergency event on the fault register the same day.',
          'Maintenance work started or completed on the maintenance register.',
          'Charge handover note at shift end with pending items clearly written.',
        ],
      },
      {
        heading: 'DLR hourly readings — practical tips',
        paragraphs: [
          'Read meters at the same clock intervals each day (for example on the hour). If a reading is taken late, note the actual time in remarks only if your circle allows—otherwise align to the standard hour slot. Double-check decimal points on kWh meters; a misplaced decimal will distort monthly consumption.',
          'When a feeder is off load, enter zero or off-state values as trained—do not copy yesterday’s reading. For parallel transformers, follow your substation SOP on which meter represents the DLR chart row.',
        ],
      },
      {
        heading: 'Feeder kWh and ampere entries',
        paragraphs: [
          'Feeder columns must match masters. If you do not see a feeder, stop and ask the admin to add it—do not use “other” remarks as a substitute. Ampere readings on heavily loaded feeders should be compared with rated capacity; unusually high amps without a matching interruption may indicate a recording error.',
        ],
      },
      {
        heading: 'Interruptions: LS, BD, EF, OC',
        paragraphs: [
          'Load shedding (LS) is planned roster interruption. Breakdown (BD) is equipment or line fault. Emergency fault (EF) and over-current (OC) trips should match SCADA or relay indications when available. Always enter from-time first, then to-time after restoration. If restoration time is unknown at handover, enter partial data with a clear remark and complete after restoration.',
        ],
      },
      {
        heading: 'Shift handover records',
        paragraphs: [
          'Outgoing operator writes pending faults, live permits, telecom issues, and abnormal battery readings. Incoming operator reads the note, acknowledges, and only then starts fresh DLR entries for the new shift. Disputes decrease when both names appear on the handover screen.',
        ],
      },
      {
        heading: 'Common mistakes and validation',
        list: [
          'Wrong operational date (yesterday selected) — check date bar first.',
          'Interruption to-time before from-time — fix before save.',
          'Feeder selected from another substation — refresh masters assignment.',
          'Duplicate interruption for the same event — search saved records.',
          'Missing hours in DLR chart — monthly completeness report will flag gaps.',
          'Printing reports before correcting the same day’s entries.',
        ],
        paragraphs: [
          'Use saved-record list screens to verify entries before month-end. View opens read-only detail; edit only if your role allows and policy permits corrections.',
        ],
      },
      {
        heading: 'Monthly report preparation',
        paragraphs: [
          'On the last day of the month, reconcile DLR, interruptions, and faults with the shift diary. Run Report Center for the closed month only after all operational dates are complete. Compare QT33 totals with manual summations for at least one feeder and one interruption type before signing the printout.',
          'Attach printouts per office habit; QT33 PDF is a convenience copy, not a replacement for official books unless your department approves it.',
        ],
      },
      {
        heading: 'Backup safety tips (especially offline app)',
        list: [
          'Export backup weekly and after large data entry days.',
          'Keep two copies: phone storage and email/cloud per IT rules.',
          'Before uninstalling, export backup and verify file opens.',
          'Do not share backup files publicly—they contain operational data.',
          'Label files with substation name and date range.',
        ],
        paragraphs: [
          `For connected accounts, contact your admin or email ${SUPPORT_EMAIL} if sync fails—do not reinstall blindly.`,
        ],
      },
    ]),
  },

  faq: {
    slug: 'faq',
    h1: 'Frequently asked questions',
    title: 'QT33 FAQ — Accounts, Offline App, Reports, Privacy',
    description:
      'Frequently asked questions about QT33 for MSEDCL-style substations: web vs Android, internet, backups, PDF export, official disclaimer, ads, and support.',
    canonical: marketingCanonical('faq'),
    items: /** @type {FaqItem[]} */ ([
      {
        question: 'What is QT33?',
        answer:
          'QT33 is independent software for 33 KV substation daily records: DLR, interruptions, battery, faults, maintenance, charge handover, and monthly reports. It is designed around real utility registers used in Maharashtra and similar DISCOM workflows.',
      },
      {
        question: 'Who can use QT33?',
        answer:
          'Substation operators, shift in-charges, and admins assigned by your organization. Connected mode requires an admin-created account. Offline Android can be used by a single operator without cloud login.',
      },
      {
        question: 'What is the difference between Web, Connected Android, and Offline Android?',
        answer:
          'The web workspace runs in a browser with multi-user sync. Connected Android uses the same cloud account and data. Offline Android stores everything locally on one device without Firebase login for daily entry.',
      },
      {
        question: 'Is internet required?',
        answer:
          'Connected web and Connected Android need internet for sign-in and sync. Offline Android works without internet after installation. You may cache some web pages in the browser, but operational sync needs connectivity.',
      },
      {
        question: 'Where is my data stored?',
        answer:
          'Connected mode: authentication via Firebase; operational records and profiles in Supabase as described in the Privacy Policy. Offline mode: local database on the device until you export or clear storage.',
      },
      {
        question: 'How do I export PDF reports?',
        answer:
          'Open Report Center, choose month and report type, preview the layout, then use Print or Export PDF from the report actions. Ensure masters and the report footer are configured first.',
      },
      {
        question: 'How do I take a backup?',
        answer:
          'Offline Android: use Export Backup in app settings and save the file safely. Connected: follow admin export tools if enabled; rely on cloud sync plus organizational backup policy.',
      },
      {
        question: 'How do I restore or import data?',
        answer:
          'Offline: use Import Backup and select a file you exported earlier. Verify record counts after import. Connected imports are admin-controlled—contact your substation admin before merging files.',
      },
      {
        question: 'What happens if I uninstall the app?',
        answer:
          'Offline: local data is removed unless you exported a backup first. Connected: cloud data remains; reinstall and sign in to sync again. Always export before uninstalling.',
      },
      {
        question: 'Is login required?',
        answer:
          'Yes for connected web and Connected Android. No for daily entry in Offline Android (single-user local profile). Public website pages do not require login.',
      },
      {
        question: 'Is QT33 official MSEDCL software?',
        answer:
          'No. QT33 is an independent digital record management tool. It is not published, endorsed, or maintained by MSEDCL or any utility unless your department formally approves it in writing. Official registers and approvals remain per your circle orders.',
      },
      {
        question: 'How do I contact support?',
        answer: `Email ${SUPPORT_EMAIL} with username, substation name, module name, and screenshots if possible. Use the Contact page for privacy or account deletion questions.`,
      },
      {
        question: 'How do I delete my connected account?',
        answer:
          'After login, open Session → Delete My Account, type DELETE, and confirm. Admins can also remove users from User Management. See Delete account information on this site.',
      },
      {
        question: 'Are advertisements shown inside the workspace?',
        answer:
          'No. Google AdSense, when enabled, may appear only on public informational pages such as About or guides—not on login, /app, dashboards, data-entry forms, modals, or print layouts.',
      },
      {
        question: 'Does QT33 sell my operational data?',
        answer:
          'No sale of personal operational data for ads. Ad partners may use cookies on public pages per the Privacy Policy. Operational records stay in your tenant (cloud) or on your device (offline).',
      },
      {
        question: 'Can I use QT33 without assigning a substation?',
        answer:
          'Operators need an assigned substation in connected mode to enter data. Admins configure assignment during user setup.',
      },
      {
        question: 'Why do feeder names look wrong in reports?',
        answer:
          'Usually masters were updated after entries were saved, or the wrong substation is selected. Fix masters, then correct entries on the affected operational dates before regenerating reports.',
      },
      {
        question: 'Can multiple operators edit the same date?',
        answer:
          'In connected mode, yes—with role permissions. Coordinate by shift to avoid duplicate interruptions. Use handover notes to communicate pending edits.',
      },
      {
        question: 'Is QT33 free?',
        answer:
          'Product licensing depends on deployment arranged with your organization or the publisher. Public website access to guides is free; workspace access requires credentials.',
      },
      {
        question: 'What browsers are supported?',
        answer:
          'Recent Chrome, Edge, or Firefox on desktop and Android. Enable JavaScript. For best results use a stable connection when saving in connected mode.',
      },
      {
        question: 'Where is the Privacy Policy?',
        answer: `Read ${SITE_URL}/privacy-policy for data categories, retention, Firebase/Supabase roles, and account deletion.`,
      },
      {
        question: 'Who is responsible for data accuracy?',
        answer:
          'Operators and authorized admins entering data are responsible for accuracy. QT33 validates formats but cannot judge engineering correctness of readings.',
      },
    ]),
  },

  features: {
    slug: 'features',
    h1: 'QT33 features',
    title: 'QT33 Features — DLR, Registers, Reports, Connected & Offline Apps',
    description:
      'Detailed QT33 modules: daily log register, interruptions, battery and fault registers, maintenance, charge handover, monthly reports, backup, connected and offline Android.',
    canonical: marketingCanonical('features'),
    sections: /** @type {GuideSection[]} */ ([
      {
        heading: 'Daily Log Register (DLR) module',
        paragraphs: [
          'The DLR module is the heart of substation recording. Operators enter hourly demand and energy readings on a chart aligned to the operational date. Feeder-wise kWh or ampere columns reflect masters configured for the substation. Min/max tracking and saved-record review help supervisors audit a day without reopening paper books.',
          'Interruption rows on the DLR screen link minutes to feeders so monthly interruption summaries stay consistent with daily evidence.',
        ],
      },
      {
        heading: 'Interruption module',
        paragraphs: [
          'Dedicated interruption entry supports types such as load shedding, breakdown, emergency fault, and over-current events with from/to timestamps, duration calculation, and remarks. Filters in list views help find events before printing monthly interruption totals.',
        ],
      },
      {
        heading: 'Battery register',
        paragraphs: [
          'Track bank voltage, charger status, maintenance cross-references, and remarks when banks are isolated. Battery data supports shift handover when charger alarms occurred overnight.',
        ],
      },
      {
        heading: 'Fault register',
        paragraphs: [
          'Document feeder trips, equipment failures, causes, restoration times, and printable fault sheets for office files. Duration fields feed monthly fault summaries.',
        ],
      },
      {
        heading: 'Maintenance register',
        paragraphs: [
          'Log planned and breakdown maintenance with equipment linkage, bay references, staff names, status, and follow-up notes. Helps answer audit questions about what was open at month end.',
        ],
      },
      {
        heading: 'Charge handover',
        paragraphs: [
          'Structured shift transfer with outgoing/incoming operator fields, pending work list, and acknowledgement. Reduces verbal-only handovers that are hard to prove later.',
        ],
      },
      {
        heading: 'Reports and month-end pack',
        paragraphs: [
          'Report Center delivers monthly consumption, min/max demand, interruption totals, energy balance, feeder load trend, abnormal consumption, event impact, and data completeness views. Month-end pack groups outputs for subdivision submission. Export to print, PDF, CSV, or share per policy.',
        ],
      },
      {
        heading: 'Connected app (web and Android)',
        paragraphs: [
          'Multi-user access with Firebase Authentication and Supabase storage. Admins manage users, substations, notices, and sync monitoring. Operators use browsers or Connected Android with the same credentials.',
        ],
      },
      {
        heading: 'Offline Android app',
        paragraphs: [
          'Single-user local database for yards without reliable internet. Full register set without cloud login for entry. Export/import backup files are the primary disaster-recovery path.',
        ],
      },
      {
        heading: 'Backup, import, and export',
        paragraphs: [
          'Offline export creates portable backup files. Import restores them on a new device. Connected deployments should combine cloud sync with organizational backup discipline. Masters export may be available for admins depending on version.',
        ],
      },
      {
        heading: 'Administration and security',
        list: [
          'Roles: main admin, substation admin, operator.',
          'Substation assignment and module permissions.',
          'Notice board and in-app feedback.',
          'Audit and sync monitor for connected sites.',
          'Account deletion and privacy controls in Session.',
        ],
      },
    ]),
  },

  about: {
    slug: 'about',
    h1: 'About QT33',
    title: 'About QT33 — 33 KV Substation Record Management',
    description:
      'Why QT33 was built for utility operators, problems it solves at 33 KV substations, and how it helps monthly reporting and audits.',
    canonical: marketingCanonical('about'),
    sections: /** @type {GuideSection[]} */ ([
      {
        heading: 'Why QT33 was created',
        paragraphs: [
          'Substation teams across Maharashtra-style distribution utilities carry a heavy daily paperwork load: DLR charts, interruption minutes, battery logs, fault sheets, maintenance notes, and month-end bundles for subdivision review. Paper registers remain official in many circles, but copies fade, handwriting varies, and totals are re-typed into Excel at month end—introducing delays and errors.',
          'QT33 was created to give operators a single disciplined workspace that mirrors familiar registers while adding validation, substation snapshots on each save, and printable monthly layouts. The goal is not to replace engineering judgment but to reduce transcription fatigue and make audits faster.',
        ],
      },
      {
        heading: 'Problems operators face without structured software',
        list: [
          'Hourly readings scattered across multiple notebooks.',
          'Interruption minutes that do not match DLR totals.',
          'Missing feeder names on month-end Excel summaries.',
          'No clear record of who entered data after a shift dispute.',
          'Late month-end packs because data was incomplete on day 25.',
          'Risk of data loss when only one person holds the Excel file.',
        ],
        paragraphs: [
          'QT33 addresses these with date-aware forms, feeder masters, saved-record review, role-based access, and Report Center previews before print.',
        ],
      },
      {
        heading: 'How QT33 helps monthly reporting',
        paragraphs: [
          'When daily entry is complete, Report Center aggregates the month automatically: consumption, interruptions, energy balance, and completeness indicators highlight gaps before you walk to the subdivision office. Operators spend less time summing columns manually; admins spend less time chasing missing dates.',
          'Print and PDF outputs use your configured footer so submitted sheets look familiar to reviewers. Connected mode lets subdivision staff with rights review the same numbers without re-collecting paper.',
        ],
      },
      {
        heading: 'Independent tool disclaimer',
        paragraphs: [
          'QT33 is an independent product. It is not official MSEDCL software unless your department explicitly adopts it. Always follow your circle orders for authoritative registers and approvals.',
        ],
      },
      {
        heading: 'Connected and offline choice',
        paragraphs: [
          'Teams with reliable internet and multiple operators should use connected web or Connected Android. Single-operator yards with strict local-only policies should use Offline Android with disciplined backup exports. Both share vocabulary so training materials apply to either path.',
        ],
      },
    ]),
  },

  contact: {
    slug: 'contact',
    h1: 'Contact',
    title: 'Contact QT33 Support',
    description:
      'Contact QT33 for product support, privacy requests, and account help. Email, website, response expectations, and independent-tool notice.',
    canonical: marketingCanonical('contact'),
    sections: /** @type {GuideSection[]} */ ([
      {
        heading: 'Support email',
        paragraphs: [
          `For product questions, sync issues, and privacy requests, email ${SUPPORT_EMAIL}. Website: ${SITE_URL}.`,
        ],
      },
      {
        heading: 'Purpose of contact',
        paragraphs: [
          'Use this channel for QT33 application support: login problems, report export questions, backup/import guidance, and privacy rights. For live grid emergencies or consumer complaints, follow your utility control room procedures—QT33 support does not operate the electricity network.',
        ],
      },
      {
        heading: 'What to include in your message',
        list: [
          'Your username (connected mode) and assigned substation name.',
          'Module name: DLR, faults, Report Center, backup, etc.',
          'Operational date affected and brief description.',
          'Browser or app version and screenshot if reporting a display issue.',
        ],
      },
      {
        heading: 'Response expectation',
        paragraphs: [
          'Messages are answered as soon as possible, typically within a few business days. Complex data issues may need cooperation from your substation admin. Account deletion for connected users can often be completed in-app via Session → Delete My Account without waiting for email.',
        ],
      },
      {
        heading: 'Independent tool notice',
        paragraphs: [
          'QT33 is an independent digital record management tool unless officially approved by your utility department. Contacting support does not constitute utility endorsement or outage reporting.',
        ],
      },
    ]),
  },

  terms: {
    slug: 'terms',
    h1: 'Terms and Conditions',
    title: 'QT33 Terms and Conditions',
    description:
      'Terms of use for QT33: acceptable use, data accuracy, backups, connected vs offline data, advertisements, limitation of liability, and contact.',
    canonical: marketingCanonical('terms'),
    lastUpdated: '29 May 2026',
    sections: /** @type {GuideSection[]} */ ([
      {
        heading: 'Agreement',
        paragraphs: [
          `By accessing ${SITE_URL}, using the QT33 web workspace, or installing QT33 mobile applications, you agree to these Terms. If you use QT33 on behalf of a utility or contractor, you also follow your employer information security and records policies.`,
        ],
      },
      {
        heading: 'Service description',
        paragraphs: [
          'QT33 provides software to record, review, and report 33 KV substation operational data. Features include DLR, interruptions, registers, and monthly reports as described on the Features page. The service is provided for legitimate operational record-keeping.',
        ],
      },
      {
        heading: 'Not a replacement for official utility records',
        paragraphs: [
          'Unless your department formally accepts QT33 outputs as authoritative, paper or official systems required by your circle remain controlling. QT33 copies are convenience and workflow aids. Operators remain responsible for complying with local orders on register format and retention.',
        ],
      },
      {
        heading: 'User responsibilities',
        list: [
          'Enter accurate data; do not falsify readings or interruptions.',
          'Protect passwords and do not share accounts.',
          'Do not attempt to disrupt sync, databases, or other users.',
          'Report suspected security issues promptly.',
        ],
      },
      {
        heading: 'Backup responsibility',
        paragraphs: [
          'You and your organization are responsible for backups, especially in offline mode. Cloud sync in connected mode does not remove the need for organizational disaster-recovery planning. The publisher is not liable for data loss where no backup was kept.',
        ],
      },
      {
        heading: 'Connected and offline data',
        paragraphs: [
          'Connected mode stores authentication and operational data with third-party providers described in the Privacy Policy. Offline mode stores data on your device. Moving between modes requires explicit export/import and admin coordination.',
        ],
      },
      {
        heading: 'Advertisements',
        paragraphs: [
          'Public informational pages on the website may display Google AdSense advertisements when enabled after publisher approval. Login, workspace (/app), dashboards, data-entry screens, modals, blank pages, error pages, and print layouts do not display ads.',
        ],
      },
      {
        heading: 'Limitation of liability',
        paragraphs: [
          'To the fullest extent permitted by law, QT33 and its publisher are not liable for indirect, incidental, or consequential damages arising from use of the software, including operational decisions, grid events, or data loss where backups were not maintained. Critical safety actions remain the duty of licensed staff and local procedures.',
        ],
      },
      {
        heading: 'Privacy policy',
        paragraphs: [
          'Personal and operational data practices are described on the Privacy Policy page at /privacy-policy.',
        ],
      },
      {
        heading: 'Changes and contact',
        paragraphs: [
          `Terms may be updated by posting a new date on this page. Continued use constitutes acceptance. Questions: ${SUPPORT_EMAIL}.`,
        ],
      },
    ]),
  },
}
