# PrimeGuard recruitment setup

The website exposes `/vacancies.html` (public) and `/recruitment.html` (private review interface).

## 1. Create the database table
In the existing PrimeGuard Supabase project open **SQL Editor**. Run the complete `recruitment-setup.sql` file from this repository once. It creates `public.pg_recruitment_applications`, enables RLS, and grants access only to the server-side service role.

## 2. Restrict the reviewer
Open **Vercel → guard2 → Settings → Environment Variables**.
Add a **Production** variable named `PG_RECRUITMENT_ADMIN_ID`.
Set its value to **your own Discord user ID** (17–20 digits, not the bot ID and not a Discord server ID). To get this ID, enable Developer Mode in Discord, right-click your own profile, then select Copy User ID.
Redeploy the project so the production function receives this setting.

This user ID is the **only account** authorised to list, read, approve or deny candidates. A direct link to the admin page, its HTML or an application ID does not grant API access.

## 3. Access
- Applicants open `https://www.primeguardsecuritynetwork.app/vacancies.html` and sign in with Discord to submit.
- Reviewers open `https://www.primeguardsecuritynetwork.app/recruitment.html`, using the Discord account configured in `PG_RECRUITMENT_ADMIN_ID`.
- Applications are limited to one per Discord account per vacancy. Repeated submissions for the same role are rejected.
- Applicants can view the review status of their own submissions.
- Applications and all review notes remain in the Supabase table, not in public HTML or browser storage.
- Approve/deny records a decision **only**. It does not automatically grant Discord roles or send DMs.

## 4. Existing configuration
The application uses the existing `SESSION_SECRET`, `PG_SUPABASE_URL` and `PG_SUPABASE_KEY` values on Vercel. Keep secrets only in the environment settings; never commit them to GitHub.
The PostgREST API must have service-role access. Existing Supabase dashboard integrations are not changed.

## 5. Dynamic vacancies (required upgrade)

To activate Create / Edit / Close / Reopen / Delete, run **`recruitment-positions-upgrade.sql`** in Supabase SQL Editor, AFTER the original `recruitment-setup.sql` (if the original has not been installed yet).

The upgrade creates `pg_recruitment_positions`, imports the seven initial positions, adds `position_id` on applications, and permits new titles without deleting older applications. New submissions are checked against an OPEN position inside Postgres. Existing applications retain their saved role name even when you delete the job posting; their position reference becomes null.

The public `/vacancies.html` page only shows OPEN positions and has no hard-coded jobs. The private `/recruitment.html` page lets the configured admin:
- Create vacancies with a title, department, summary, job description, requirements and optional location.
- Select work arrangement: Remote / Hybrid / On-site.
- Select position category: Volunteer / Full-time / Part-time / Contract / Internship.
- Close or reopen recruitment without deleting the listing.
- Delete a listing while retaining historical applications.
- Continue reviewing and deciding applications as before.

**No new API keys or environment variables are needed** beyond `PG_RECRUITMENT_ADMIN_ID` and the existing Supabase variables. The SQL migration must be executed by an authorised person inside Supabase before the vacancy management features work. The labels Full-time and Part-time are administrator-selected categories; no compensation or employment terms are implied unless a job description states them.

After running the SQL, visit `/vacancies.html` to see the imported jobs and `/recruitment.html` for job management.
