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
