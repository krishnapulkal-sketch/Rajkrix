-- =============================================================================
-- Migration: Fix schema constraints, missing columns, and core SQL functions
-- =============================================================================

-- 1. Update background_jobs.job_type CHECK constraint to support all worker job types
ALTER TABLE public.background_jobs
    DROP CONSTRAINT IF EXISTS background_jobs_job_type_check;

ALTER TABLE public.background_jobs
    ADD CONSTRAINT background_jobs_job_type_check
    CHECK (job_type IN (
        'prep_meeting',
        'refresh_briefing',
        'parse_document',
        'extract_outcomes',
        'memory_sync',
        'calendar_sync',
        'transcript_analysis',
        'openclaw_recon',
        'attendance_join',
        'information_gather'
    ));

-- 2. Update llm_usage_ledger.operation_type CHECK constraint to allow transcript_analysis
ALTER TABLE public.llm_usage_ledger
    DROP CONSTRAINT IF EXISTS llm_usage_ledger_operation_type_check;

ALTER TABLE public.llm_usage_ledger
    ADD CONSTRAINT llm_usage_ledger_operation_type_check
    CHECK (operation_type IN (
        'briefing',
        'document_map',
        'document_reduce',
        'outcome_proposal',
        'chat',
        'transcript_analysis'
    ));

-- 3. Add missing columns to briefings and user_profiles
ALTER TABLE public.briefings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.briefings ADD COLUMN IF NOT EXISTS degraded_reason TEXT;
ALTER TABLE public.briefings ADD COLUMN IF NOT EXISTS post_meeting_summary TEXT;

ALTER TABLE public.user_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- 4. Provision seed_test_user helper used by AuthService & integration tests
CREATE OR REPLACE FUNCTION public.seed_test_user(
    p_user_id UUID,
    p_email TEXT,
    p_budget NUMERIC DEFAULT 25.00,
    p_spend NUMERIC DEFAULT 0.00
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    INSERT INTO auth.users (id, email)
    VALUES (p_user_id, p_email)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_profiles (
        id, email, monthly_budget_usd, current_month_spend_usd
    )
    VALUES (
        p_user_id, p_email, GREATEST(p_budget, 5.00), GREATEST(p_spend, 0.00)
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        monthly_budget_usd = EXCLUDED.monthly_budget_usd,
        current_month_spend_usd = EXCLUDED.current_month_spend_usd,
        updated_at = NOW();
END;
$$;

-- 5. Provision execute_gdpr_account_deletion helper used by DELETE /api/v1/users/me
CREATE OR REPLACE FUNCTION public.execute_gdpr_account_deletion(
    p_user_id UUID,
    p_user_hash TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    UPDATE public.user_profiles
    SET account_status = 'deleting', updated_at = NOW()
    WHERE id = p_user_id;

    UPDATE public.background_jobs
    SET status = 'cancelled',
        completed_at = NOW(),
        lease_expires_at = NULL,
        updated_at = NOW()
    WHERE user_id = p_user_id
      AND status IN ('queued', 'running');

    UPDATE public.audit_events
    SET user_id = NULL,
        original_user_hash = p_user_hash
    WHERE user_id = p_user_id;

    DELETE FROM public.user_profiles WHERE id = p_user_id;
    DELETE FROM auth.users WHERE id = p_user_id;
END;
$$;

GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.seed_test_user(UUID, TEXT, NUMERIC, NUMERIC) TO authenticated, service_role, postgres;
GRANT EXECUTE ON FUNCTION public.execute_gdpr_account_deletion(UUID, TEXT) TO authenticated, service_role, postgres;

