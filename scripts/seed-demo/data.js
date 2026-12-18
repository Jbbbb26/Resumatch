// Demo data for the final presentation. Every value passes the same
// validators the app uses (see tests/seedDemo.test.js).
//
// Keys (e.g. "maria") are stable handles used by the scenario below and in
// the generated e-mail addresses. Company and people names are fictional.

const DAY = 24 * 60 * 60 * 1000;
export const daysAgo = (days, now = Date.now()) => new Date(now - days * DAY).toISOString();
export const daysAhead = (days, hour = 10, now = Date.now()) => {
  const date = new Date(now + days * DAY);
  date.setUTCHours(hour - 8, 0, 0, 0); // hour in Philippine time (UTC+8)
  return date.toISOString();
};

const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;
const para = (...lines) => lines.map((line) => `<p>${line}</p>`).join('');

export const COMPANIES = [
  {
    key: 'northwind',
    recruiter: { key: 'andrea', fullName: 'Andrea Villanueva' },
    details: {
      companyName: 'Northwind Digital Solutions',
      industry: 'Information Technology',
      size: '51-200',
      website: 'https://northwind-digital.example.com',
      location: 'Makati, Metro Manila',
      description: 'Northwind Digital Solutions builds web and mobile products for Philippine retailers and logistics companies. Our teams work in small squads with a shared design system, weekly demos and a strong mentoring culture for junior developers.',
    },
  },
  {
    key: 'visayas',
    recruiter: { key: 'ramon', fullName: 'Ramon Dela Cruz' },
    details: {
      companyName: 'Visayas Fresh Foods Corp.',
      industry: 'Food Manufacturing & Distribution',
      size: '201-500',
      website: 'https://visayas-fresh.example.com',
      location: 'Cebu City, Cebu',
      description: 'Visayas Fresh Foods supplies packaged produce and frozen goods to supermarkets across the Visayas and Mindanao. We are modernising our warehouses and analytics, and we hire locally whenever we can.',
    },
  },
  {
    key: 'lumen',
    recruiter: { key: 'patricia', fullName: 'Patricia Gomez' },
    details: {
      companyName: 'Lumen Health Partners',
      industry: 'Healthcare Services',
      size: '101-250',
      website: 'https://lumen-health.example.com',
      location: 'Quezon City, Metro Manila',
      description: 'Lumen Health Partners provides telehealth, medical scheduling and patient support services to clinics in the Philippines and abroad. Many of our roles are remote-friendly.',
    },
  },
];

// created: days since the listing was posted. state: open (default), closed, archived.
export const JOBS = [
  {
    key: 'frontend', company: 'northwind', created: 21,
    title: 'Junior Frontend Developer (React)', location: 'Makati, Metro Manila', work_type: 'Hybrid',
    employment_type: 'Full-time', experience_level: 'Entry-level', job_category: 'Software Development & Engineering',
    salary_min: 30000, salary_max: 40000,
    description: para('Join our product squad to build responsive web screens for retail clients.')
      + list(['Build reusable React components from Figma designs', 'Write clean, accessible HTML and CSS', 'Fix UI bugs reported by QA and customers', 'Review pull requests with senior developers']),
    requirements: list(['Bachelor’s degree in Information Technology, Computer Science or related field', 'Experience building web pages with React and JavaScript', 'Good understanding of HTML, CSS and responsive design', 'Familiar with Git and pull requests']),
    required_skills: ['React', 'JavaScript', 'HTML', 'CSS'], preferred_skills: ['Tailwind CSS', 'Git'],
  },
  {
    key: 'backend', company: 'northwind', created: 30,
    title: 'Backend Developer (Node.js)', location: 'Makati, Metro Manila', work_type: 'Remote',
    employment_type: 'Full-time', experience_level: 'Mid-level', job_category: 'Software Development & Engineering',
    salary_min: 55000, salary_max: 75000,
    description: para('Design and maintain the APIs behind our ordering and delivery apps.')
      + list(['Build REST APIs with Node.js and Express', 'Design PostgreSQL tables, indexes and migrations', 'Monitor production issues and improve performance', 'Write automated tests for critical services']),
    requirements: list(['At least 2 years of backend development with Node.js', 'Strong SQL skills, preferably PostgreSQL', 'Experience designing and documenting REST APIs', 'Comfortable working remotely with a distributed team']),
    required_skills: ['Node.js', 'Express', 'PostgreSQL', 'REST APIs'], preferred_skills: ['Docker', 'Supabase'],
  },
  {
    key: 'qa', company: 'northwind', created: 45,
    title: 'QA Analyst', location: 'Makati, Metro Manila', work_type: 'On-site',
    employment_type: 'Full-time', experience_level: 'Entry-level', job_category: 'Software Development & Engineering',
    salary_min: 28000, salary_max: 35000,
    description: para('Make sure every release of our apps works the way customers expect.')
      + list(['Write and run test cases for new features', 'Log and track bugs until they are fixed', 'Run regression tests before each release', 'Work with developers to reproduce issues']),
    requirements: list(['Knowledge of manual testing techniques and test case design', 'Experience using a bug tracking tool', 'Attention to detail and clear written communication']),
    required_skills: ['Manual Testing', 'Test Cases', 'Bug Tracking'], preferred_skills: ['Selenium', 'Jira'],
  },
  {
    key: 'uiux', company: 'northwind', created: 14,
    title: 'UI/UX Designer', location: 'Makati, Metro Manila', work_type: 'Hybrid',
    employment_type: 'Contract', experience_level: 'Mid-level', job_category: 'Design & Creative',
    salary_min: 45000, salary_max: 60000,
    description: para('Shape how thousands of shoppers use our clients’ apps.')
      + list(['Run user interviews and usability tests', 'Create wireframes, prototypes and high-fidelity designs', 'Maintain our shared design system in Figma']),
    requirements: list(['At least 2 years designing web or mobile products', 'Portfolio showing user research and design process', 'Strong Figma skills']),
    required_skills: ['Figma', 'User Research', 'Wireframing'], preferred_skills: ['Prototyping'],
  },
  {
    key: 'senior', company: 'northwind', created: 75, state: 'closed',
    title: 'Senior Full-Stack Engineer', location: '', work_type: 'Remote',
    employment_type: 'Full-time', experience_level: 'Senior', job_category: 'Software Development & Engineering',
    salary_min: 110000, salary_max: 140000,
    description: para('Lead the technical design of our new logistics platform.')
      + list(['Own features end to end, from database to user interface', 'Mentor junior and mid-level developers', 'Make architecture decisions with the engineering manager']),
    requirements: list(['At least 6 years of full-stack development', 'Deep experience with React, Node.js and PostgreSQL', 'Experience designing scalable systems']),
    required_skills: ['React', 'Node.js', 'PostgreSQL', 'System Design'], preferred_skills: ['AWS'],
  },
  {
    key: 'supply', company: 'visayas', created: 35,
    title: 'Supply Chain Analyst', location: 'Cebu City, Cebu', work_type: 'On-site',
    employment_type: 'Full-time', experience_level: 'Mid-level', job_category: 'Manufacturing & Logistics',
    salary_min: 35000, salary_max: 45000,
    description: para('Help our warehouses keep the right stock in the right place.')
      + list(['Forecast demand for fresh and frozen products', 'Track inventory levels across three warehouses', 'Prepare weekly supply reports for management']),
    requirements: list(['At least 2 years in supply chain, logistics or inventory planning', 'Advanced Excel skills', 'Experience analysing inventory and sales data']),
    required_skills: ['Excel', 'Inventory Management', 'Data Analysis'], preferred_skills: ['SAP', 'Power BI'],
  },
  {
    key: 'data', company: 'visayas', created: 18,
    title: 'Data Analyst', location: 'Cebu City, Cebu', work_type: 'Hybrid',
    employment_type: 'Full-time', experience_level: 'Entry-level', job_category: 'Other',
    salary_min: 30000, salary_max: 42000,
    description: para('Turn sales and warehouse data into decisions.')
      + list(['Write SQL queries to prepare reports', 'Build dashboards for the sales and operations teams', 'Explain trends to managers in simple terms']),
    requirements: list(['Degree in Statistics, Mathematics, IT or a related field', 'Good SQL and Excel skills', 'Experience creating charts and dashboards']),
    required_skills: ['SQL', 'Excel', 'Data Visualization'], preferred_skills: ['Python', 'Power BI'],
  },
  {
    key: 'csr', company: 'visayas', created: 6,
    title: 'Customer Service Representative (Bilingual)', location: 'Cebu City, Cebu', work_type: 'On-site',
    employment_type: 'Full-time', experience_level: 'Entry-level', job_category: 'Customer Service',
    salary_min: 20000, salary_max: 26000,
    description: para('Be the friendly voice our supermarket partners call first.')
      + list(['Answer order and delivery questions by phone and email', 'Log customer requests in our CRM', 'Coordinate with the warehouse on urgent orders']),
    requirements: list(['Excellent spoken and written English and Cebuano', 'Customer service experience is an advantage', 'Willing to work on-site in Cebu City']),
    required_skills: ['Customer Service', 'Communication Skills'], preferred_skills: ['CRM Software'],
  },
  {
    key: 'warehouse', company: 'visayas', created: 90, state: 'archived',
    title: 'Warehouse Operations Supervisor', location: 'Cebu City, Cebu', work_type: 'On-site',
    employment_type: 'Full-time', experience_level: 'Senior', job_category: 'Manufacturing & Logistics',
    salary_min: 40000, salary_max: 50000,
    description: para('Lead the night shift of our main cold-storage warehouse.')
      + list(['Supervise a team of 25 warehouse staff', 'Enforce food safety and cold-chain procedures', 'Report daily output and incidents']),
    requirements: list(['At least 5 years in warehouse operations', 'Experience leading large teams', 'Knowledge of food safety standards']),
    required_skills: ['Warehouse Management', 'Team Leadership', 'Food Safety'], preferred_skills: ['Inventory Management'],
  },
  {
    key: 'va', company: 'lumen', created: 28,
    title: 'Healthcare Virtual Assistant', location: '', work_type: 'Remote',
    employment_type: 'Part-time', experience_level: 'Entry-level', job_category: 'Healthcare & Medical',
    salary_min: 18000, salary_max: 25000,
    description: para('Support busy clinics with scheduling and patient communication.')
      + list(['Schedule and confirm patient appointments', 'Answer patient emails and calls', 'Update records in the clinic’s EHR system']),
    requirements: list(['Familiar with medical terminology', 'Organised, with experience managing schedules', 'Clear communication skills in English']),
    required_skills: ['Medical Terminology', 'Scheduling', 'Communication Skills'], preferred_skills: ['EHR Systems'],
  },
  {
    key: 'hr', company: 'lumen', created: 60,
    title: 'HR Generalist', location: 'Quezon City, Metro Manila', work_type: 'On-site',
    employment_type: 'Full-time', experience_level: 'Mid-level', job_category: 'Human Resources',
    salary_min: 30000, salary_max: 40000,
    description: para('Support our growing team from hiring to their first year.')
      + list(['Manage recruitment for clinical and support roles', 'Handle employee relations concerns', 'Keep HR records and policies up to date']),
    requirements: list(['At least 2 years of HR generalist experience', 'Working knowledge of Philippine labor law', 'Experience with recruitment and onboarding']),
    required_skills: ['Recruitment', 'Employee Relations', 'Labor Law'], preferred_skills: ['HRIS'],
  },
  {
    key: 'nurse', company: 'lumen', created: 24,
    title: 'Registered Nurse – Telehealth', location: '', work_type: 'Remote',
    employment_type: 'Full-time', experience_level: 'Mid-level', job_category: 'Healthcare & Medical',
    salary_min: 45000, salary_max: 55000,
    description: para('Assess and guide patients through video and phone consultations.')
      + list(['Conduct remote patient assessments and triage', 'Document consultations in the EHR', 'Escalate urgent cases to physicians']),
    requirements: list(['Active Philippine nursing license', 'At least 2 years of clinical nursing experience', 'Experience with telehealth or remote patient care']),
    required_skills: ['Nursing License', 'Patient Assessment', 'Telehealth'], preferred_skills: ['Triage'],
  },
  {
    key: 'itsupport', company: 'lumen', created: 10,
    title: 'IT Support Specialist', location: 'Quezon City, Metro Manila', work_type: 'Hybrid',
    employment_type: 'Full-time', experience_level: 'Entry-level', job_category: 'Other',
    salary_min: 25000, salary_max: 32000,
    description: para('Keep our clinics and remote staff connected.')
      + list(['Troubleshoot laptops, printers and network issues', 'Set up accounts and devices for new staff', 'Answer help desk tickets on time']),
    requirements: list(['Experience troubleshooting Windows computers', 'Basic networking knowledge', 'Patient and helpful attitude with non-technical users']),
    required_skills: ['Troubleshooting', 'Windows', 'Networking'], preferred_skills: ['Active Directory'],
  },
];

const exp = (title, company, startDate, endDate, responsibilities) => ({ title, company, startDate, endDate, responsibilities });
const edu = (degree, school, year) => ({ degree, school, year });

export const APPLICANTS = [
  {
    key: 'maria', fullName: 'Maria Santos', location: 'Cebu City, Cebu', phone: '+63 917 555 0101',
    headline: 'Junior Frontend Developer',
    summary: 'Fresh IT graduate who builds responsive web apps with React. Completed a six-month frontend internship and a capstone project used by our university library.',
    skills: ['React', 'JavaScript', 'HTML', 'CSS', 'Tailwind CSS', 'Git', 'Figma'],
    experience: [
      exp('Frontend Developer Intern', 'Cebu Tech Hub', '2025-06', '2025-12', ['Built React components for a booking web app', 'Converted Figma designs into responsive pages', 'Fixed UI bugs reported by the QA team']),
    ],
    education: [edu('BS Information Technology', 'University of San Carlos', '2022–2026')],
    links: { linkedin: 'https://www.linkedin.com/in/maria-santos-demo', portfolio: '', facebook: '', github: 'https://github.com/maria-santos-demo' },
  },
  {
    key: 'joshua', fullName: 'Joshua Reyes', location: 'Quezon City, Metro Manila', phone: '+63 918 555 0102',
    headline: 'Backend Developer',
    summary: 'Backend developer with three years of experience building REST APIs in Node.js and PostgreSQL for e-commerce platforms.',
    skills: ['Node.js', 'Express', 'PostgreSQL', 'REST APIs', 'Docker', 'JavaScript', 'Supabase'],
    experience: [
      exp('Backend Developer', 'ShopLokal Inc.', '2023-01', '2026-10', ['Designed REST APIs with Node.js and Express', 'Optimised PostgreSQL queries and indexes', 'Containerised services with Docker']),
      exp('Junior Web Developer', 'Pixel Forge Studio', '2021-06', '2022-12', ['Maintained PHP and JavaScript websites', 'Wrote SQL reports for clients']),
    ],
    education: [edu('BS Computer Science', 'University of the Philippines Diliman', '2017–2021')],
    links: { linkedin: 'https://www.linkedin.com/in/joshua-reyes-demo', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'angelica', fullName: 'Angelica Cruz', location: 'Davao City, Davao del Sur', phone: '+63 919 555 0103',
    headline: 'QA Analyst',
    summary: 'Detail-oriented QA analyst experienced in manual testing, writing test cases and tracking bugs in Jira.',
    skills: ['Manual Testing', 'Test Cases', 'Bug Tracking', 'Jira', 'Selenium', 'SQL'],
    experience: [
      exp('QA Tester', 'Mindanao Software Labs', '2024-02', '2026-09', ['Wrote and ran test cases for web releases', 'Logged and tracked bugs in Jira', 'Automated smoke tests with Selenium']),
    ],
    education: [edu('BS Information Systems', 'Ateneo de Davao University', '2019–2023')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'carlo', fullName: 'Carlo Mendoza', location: 'Makati, Metro Manila', phone: '+63 920 555 0104',
    headline: 'UI/UX Designer',
    summary: 'Product designer who runs user research and turns findings into clear prototypes in Figma.',
    skills: ['Figma', 'User Research', 'Wireframing', 'Prototyping', 'Adobe XD'],
    experience: [
      exp('UI/UX Designer', 'Bayanihan Apps', '2022-03', '2026-08', ['Ran usability tests with customers', 'Designed wireframes and prototypes in Figma', 'Maintained the company design system']),
    ],
    education: [edu('BS Multimedia Arts', 'De La Salle–College of Saint Benilde', '2017–2021')],
    links: { linkedin: '', portfolio: 'https://carlo-mendoza-demo.example.com', facebook: '', github: '' },
  },
  {
    key: 'kristine', fullName: 'Kristine Lim', location: 'Iloilo City, Iloilo', phone: '+63 921 555 0105',
    headline: 'Data Analyst',
    summary: 'Data analyst who writes SQL, builds Power BI dashboards and explains trends to non-technical teams.',
    skills: ['SQL', 'Excel', 'Python', 'Power BI', 'Data Visualization', 'Data Analysis'],
    experience: [
      exp('Junior Data Analyst', 'Western Visayas Retail Group', '2024-05', '2026-10', ['Wrote SQL queries for weekly sales reports', 'Built Power BI dashboards for store managers', 'Analysed inventory data to reduce stock-outs']),
    ],
    education: [edu('BS Statistics', 'University of the Philippines Visayas', '2020–2024')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'paolo', fullName: 'Paolo Garcia', location: 'Cagayan de Oro, Misamis Oriental', phone: '+63 922 555 0106',
    headline: 'Supply Chain Specialist',
    summary: 'Supply chain specialist with four years of inventory planning for food distribution.',
    skills: ['Inventory Management', 'Excel', 'SAP', 'Data Analysis', 'Logistics'],
    experience: [
      exp('Inventory Planner', 'Mindanao Food Distributors', '2022-01', '2026-09', ['Forecast weekly demand for 300 products', 'Managed stock levels across two warehouses in SAP', 'Prepared Excel reports for management']),
    ],
    education: [edu('BS Industrial Engineering', 'Xavier University – Ateneo de Cagayan', '2017–2021')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'bea', fullName: 'Bea Navarro', location: 'Baguio, Benguet', phone: '+63 923 555 0107',
    headline: 'Customer Support Specialist',
    summary: 'Friendly customer support specialist with experience in phone and email support using CRM tools.',
    skills: ['Customer Service', 'Communication Skills', 'CRM Software', 'Zendesk'],
    experience: [
      exp('Customer Support Associate', 'Highland Contact Solutions', '2023-04', '2026-07', ['Answered customer calls and emails', 'Logged tickets in Zendesk', 'Kept customer satisfaction above target']),
    ],
    education: [edu('BA Communication', 'Saint Louis University', '2018–2022')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'miguel', fullName: 'Miguel Torres', location: 'Pasig, Metro Manila', phone: '+63 924 555 0108',
    headline: 'IT Support Specialist',
    summary: 'IT support specialist who troubleshoots Windows, network and account issues for office teams.',
    skills: ['Troubleshooting', 'Windows', 'Networking', 'Active Directory', 'Help Desk'],
    experience: [
      exp('IT Help Desk Technician', 'Ortigas BPO Services', '2023-08', '2026-10', ['Resolved help desk tickets for 400 staff', 'Set up laptops and user accounts in Active Directory', 'Fixed office network and printer issues']),
    ],
    education: [edu('BS Computer Engineering', 'Rizal Technological University', '2019–2023')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'liza', fullName: 'Liza Fernandez', location: 'Bacolod, Negros Occidental', phone: '+63 925 555 0109',
    headline: 'Registered Nurse',
    summary: 'Registered nurse with clinical and telehealth experience in patient assessment and triage.',
    skills: ['Nursing License', 'Patient Assessment', 'Telehealth', 'Triage', 'Medical Terminology', 'EHR Systems'],
    experience: [
      exp('Staff Nurse', 'Bacolod Medical Center', '2021-07', '2024-06', ['Assessed and monitored patients in the medical ward', 'Documented care in the EHR system']),
      exp('Telehealth Nurse', 'CareLink Remote Health', '2024-07', '2026-09', ['Conducted video consultations and triage', 'Escalated urgent cases to physicians']),
    ],
    education: [edu('BS Nursing', 'University of St. La Salle', '2017–2021')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'ella', fullName: 'Ella Ramos', location: 'Taguig, Metro Manila', phone: '+63 926 555 0110',
    headline: 'HR Generalist',
    summary: 'HR generalist experienced in recruitment, onboarding and employee relations under Philippine labor law.',
    skills: ['Recruitment', 'Employee Relations', 'Labor Law', 'HRIS', 'Onboarding'],
    experience: [
      exp('HR Associate', 'BGC Shared Services', '2022-02', '2026-08', ['Managed end-to-end recruitment for support roles', 'Handled employee relations cases', 'Maintained records in the HRIS']),
    ],
    education: [edu('BS Psychology', 'Polytechnic University of the Philippines', '2017–2021')],
    links: { linkedin: '', portfolio: '', facebook: '', github: '' },
  },
  {
    key: 'daniel', fullName: 'Daniel Aquino', location: 'Manila, Metro Manila', phone: '+63 927 555 0111',
    headline: 'Frontend Developer',
    summary: 'Frontend developer with two years of React and TypeScript experience building dashboards.',
    skills: ['React', 'JavaScript', 'TypeScript', 'CSS', 'HTML', 'Git', 'Tailwind CSS'],
    experience: [
      exp('Frontend Developer', 'Intramuros Digital', '2024-06', '2026-10', ['Built admin dashboards in React and TypeScript', 'Improved page load speed by 40%', 'Wrote reusable CSS components']),
    ],
    education: [edu('BS Computer Science', 'University of Santo Tomas', '2020–2024')],
    links: { linkedin: '', portfolio: '', facebook: '', github: 'https://github.com/daniel-aquino-demo' },
  },
];

// stage: where the application ends up. applied = days ago it was submitted.
// interview: { inDays, mode, location, notes } for applications at Interview.
// reason / feedback: for Rejected. Moves are always forward, as in the app.
export const APPLICATIONS = [
  { applicant: 'maria', job: 'frontend', stage: 'screening', applied: 6 },
  { applicant: 'maria', job: 'data', stage: 'rejected', applied: 9, reason: 'experience', feedback: 'Thank you for applying. We chose a candidate with more SQL reporting experience for this role.' },
  { applicant: 'daniel', job: 'frontend', stage: 'offer', applied: 19 },
  { applicant: 'daniel', job: 'senior', stage: 'applied', applied: 70 },
  { applicant: 'joshua', job: 'backend', stage: 'interview', applied: 12, interview: { inDays: 3, mode: 'Video call', location: 'https://meet.google.com/abc-defg-hij', notes: 'Technical interview with our engineering lead. Please prepare to walk through one API you built.' } },
  { applicant: 'angelica', job: 'qa', stage: 'hired', applied: 40 },
  { applicant: 'miguel', job: 'qa', stage: 'rejected', applied: 25, reason: 'qualifications', feedback: 'We were looking for more hands-on software testing experience. We encourage you to apply again in the future.' },
  { applicant: 'carlo', job: 'uiux', stage: 'interview', applied: 8, interview: { inDays: 5, mode: 'In person', location: '12F Northwind Tower, Ayala Avenue, Makati', notes: 'Please bring your portfolio. The design review takes about one hour.' } },
  { applicant: 'kristine', job: 'data', stage: 'screening', applied: 15 },
  { applicant: 'kristine', job: 'supply', stage: 'applied', applied: 2 },
  { applicant: 'paolo', job: 'supply', stage: 'offer', applied: 30 },
  { applicant: 'bea', job: 'csr', stage: 'applied', applied: 1 },
  { applicant: 'liza', job: 'nurse', stage: 'interview', applied: 5, interview: { inDays: 4, mode: 'Phone call', location: '+63 2 8555 0199', notes: 'A short phone screen with our nursing supervisor.' } },
  { applicant: 'liza', job: 'va', stage: 'withdrawn', applied: 18 },
  { applicant: 'ella', job: 'hr', stage: 'screening', applied: 50 },
  { applicant: 'miguel', job: 'itsupport', stage: 'applied', applied: 4 },
];

// Conversations: [sender ('recruiter' | 'applicant'), text]. All are marked read except the last.
export const MESSAGES = [
  { applicant: 'joshua', job: 'backend', thread: [
    ['recruiter', 'Hi Joshua, thanks for applying! We scheduled your technical interview. The meeting link is in your application details.'],
    ['applicant', 'Thank you, Andrea. I will be there. Is there anything I should prepare?'],
    ['recruiter', 'Please be ready to walk us through one API you designed, including the database tables.'],
  ] },
  { applicant: 'daniel', job: 'frontend', thread: [
    ['recruiter', 'Hi Daniel, we are happy to tell you we are preparing an offer for the Junior Frontend Developer role.'],
    ['applicant', 'That is great news, thank you! When can I expect the details?'],
  ] },
  { applicant: 'carlo', job: 'uiux', thread: [
    ['recruiter', 'Hi Carlo, see you at our office for the design review. Please bring two case studies.'],
  ] },
];

export const SAVED_JOBS = [
  { applicant: 'maria', job: 'qa' },
  { applicant: 'maria', job: 'backend' },
  { applicant: 'kristine', job: 'supply' },
  { applicant: 'bea', job: 'va' },
];

// Forward-only path the recruiter takes to reach each final stage.
export const STAGE_PATHS = {
  applied: [],
  screening: ['screening'],
  interview: ['screening', 'interview'],
  // Applicants move one stage at a time, so Offer and Hired pass through Interview.
  offer: ['screening', 'interview', 'offer'],
  hired: ['screening', 'interview', 'offer', 'hired'],
  rejected: ['screening', 'rejected'],
  withdrawn: [],
};
