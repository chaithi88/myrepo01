--
-- PostgreSQL database dump
--

\restrict SDBSKdlR28FuD7doW8LThwExgaFasgndTWmc0ZBxNsydWNgxHus3d3nge2fJuXA

-- Dumped from database version 18.4
-- Dumped by pg_dump version 18.6 (Debian 18.6-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: 
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: app_user; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.app_user (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    external_oidc_sub text,
    display_name text NOT NULL,
    email text,
    phone_e164 text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deactivated_at timestamp with time zone
);


ALTER TABLE public.app_user OWNER TO rideguard;

--
-- Name: audit_event; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.audit_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    actor_id text NOT NULL,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id text NOT NULL,
    reason text,
    state_version integer,
    policy_revision integer,
    request_id text,
    outcome text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    before_state text,
    after_state text,
    session_id uuid
);


ALTER TABLE public.audit_event OWNER TO rideguard;

--
-- Name: authorized_driver; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.authorized_driver (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    person_ref text NOT NULL,
    student_id uuid NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL
);


ALTER TABLE public.authorized_driver OWNER TO rideguard;

--
-- Name: batch; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.batch (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    lane_id text NOT NULL,
    state text NOT NULL,
    version integer DEFAULT 1 NOT NULL
);


ALTER TABLE public.batch OWNER TO rideguard;

--
-- Name: batch_visit; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.batch_visit (
    batch_id uuid NOT NULL,
    visit_id uuid NOT NULL,
    ordinal integer NOT NULL
);


ALTER TABLE public.batch_visit OWNER TO rideguard;

--
-- Name: carpool; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.carpool (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    label text,
    status text DEFAULT 'proposed'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL
);


ALTER TABLE public.carpool OWNER TO rideguard;

--
-- Name: carpool_approval; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.carpool_approval (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    carpool_id uuid NOT NULL,
    student_id uuid NOT NULL,
    approver_kind text NOT NULL,
    approver_id uuid NOT NULL,
    decision text NOT NULL,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT carpool_approval_approver_kind_check CHECK ((approver_kind = ANY (ARRAY['guardian'::text, 'school'::text]))),
    CONSTRAINT carpool_approval_decision_check CHECK ((decision = ANY (ARRAY['approve'::text, 'reject'::text])))
);


ALTER TABLE public.carpool_approval OWNER TO rideguard;

--
-- Name: carpool_participant; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.carpool_participant (
    carpool_id uuid NOT NULL,
    student_id uuid NOT NULL
);


ALTER TABLE public.carpool_participant OWNER TO rideguard;

--
-- Name: delegation; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.delegation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    student_id uuid NOT NULL,
    delegate_name text NOT NULL,
    delegate_contact text NOT NULL,
    school_date date NOT NULL,
    window_start timestamp with time zone NOT NULL,
    window_end timestamp with time zone NOT NULL,
    creator_user_id uuid NOT NULL,
    authorization_revision integer DEFAULT 1 NOT NULL,
    state text NOT NULL,
    consumption_release_commit_id uuid,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT delegation_one_consumption CHECK (((state <> 'consumed'::text) OR (consumption_release_commit_id IS NOT NULL))),
    CONSTRAINT delegation_state_check CHECK ((state = ANY (ARRAY['proposed'::text, 'pending_guardian_approval'::text, 'pending_school_approval'::text, 'active'::text, 'revoked'::text, 'expired'::text, 'consumed'::text])))
);


ALTER TABLE public.delegation OWNER TO rideguard;

--
-- Name: delegation_claim; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.delegation_claim (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    delegation_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    access_approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.delegation_claim OWNER TO rideguard;

--
-- Name: device; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.device (
    id text NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    device_type text NOT NULL,
    status text DEFAULT 'enrolled'::text NOT NULL
);


ALTER TABLE public.device OWNER TO rideguard;

--
-- Name: device_health; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.device_health (
    device_id text NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    state text NOT NULL,
    detail text
);


ALTER TABLE public.device_health OWNER TO rideguard;

--
-- Name: dismissal_session; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.dismissal_session (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    school_date date NOT NULL,
    mode text NOT NULL,
    policy_revision integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT dismissal_session_mode_check CHECK ((mode = ANY (ARRAY['STANDARD'::text, 'ENHANCED_SECURITY'::text])))
);


ALTER TABLE public.dismissal_session OWNER TO rideguard;

--
-- Name: driver_verification; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.driver_verification (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    visit_id uuid NOT NULL,
    verifier_user_id uuid NOT NULL,
    method text NOT NULL,
    person_ref text NOT NULL,
    authorization_revision integer NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.driver_verification OWNER TO rideguard;

--
-- Name: edge_controller_epoch; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.edge_controller_epoch (
    school_id uuid NOT NULL,
    epoch integer DEFAULT 1 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.edge_controller_epoch OWNER TO rideguard;

--
-- Name: exception_case; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.exception_case (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid,
    exception_type text NOT NULL,
    severity text NOT NULL,
    owner_user_id uuid,
    state text DEFAULT 'open'::text NOT NULL,
    evidence jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reason text,
    version integer DEFAULT 1 NOT NULL,
    student_id uuid,
    dismissal_id uuid,
    visit_id uuid,
    lane_id text,
    family_label text,
    restriction_detail text,
    evidence_summary text,
    policy_summary text,
    prior_actions_json text DEFAULT '[]'::text NOT NULL,
    allowed_resolutions_json text DEFAULT '[]'::text NOT NULL,
    evidence_refs_json text DEFAULT '[]'::text NOT NULL,
    secondary_reviewer_required integer DEFAULT 0 NOT NULL,
    secondary_reviewer_user_id uuid,
    resolution text,
    resolved_at timestamp with time zone,
    opened_at timestamp with time zone,
    actor_id text,
    actor_role text,
    delegation_id uuid
);


ALTER TABLE public.exception_case OWNER TO rideguard;

--
-- Name: exception_resolution_proposal; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.exception_resolution_proposal (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    exception_id uuid NOT NULL,
    proposer_user_id text NOT NULL,
    proposed_resolution text NOT NULL,
    evidence_ids_json text DEFAULT '[]'::text NOT NULL,
    revision integer NOT NULL,
    evidence_revision text NOT NULL,
    proposal_digest text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    superseded_at timestamp with time zone,
    audit_id uuid
);


ALTER TABLE public.exception_resolution_proposal OWNER TO rideguard;

--
-- Name: exception_secondary_approval; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.exception_secondary_approval (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    exception_id uuid NOT NULL,
    reviewer_user_id text NOT NULL,
    reviewer_role text NOT NULL,
    proposer_user_id text NOT NULL,
    proposed_resolution text NOT NULL,
    evidence_revision text NOT NULL,
    proposal_digest text NOT NULL,
    valid integer DEFAULT 1 NOT NULL,
    approved_at timestamp with time zone DEFAULT now() NOT NULL,
    invalidated_at timestamp with time zone,
    audit_id uuid,
    proposal_id uuid,
    proposal_revision integer
);


ALTER TABLE public.exception_secondary_approval OWNER TO rideguard;

--
-- Name: family; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.family (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    label text NOT NULL
);


ALTER TABLE public.family OWNER TO rideguard;

--
-- Name: guardian_invitation; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.guardian_invitation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    family_id uuid,
    guardian_user_id uuid NOT NULL,
    student_id uuid NOT NULL,
    issued_by_user_id uuid NOT NULL,
    state text NOT NULL,
    permissions text[] NOT NULL,
    note text,
    accept_token_hash text,
    expires_at timestamp with time zone,
    accepted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    decided_at timestamp with time zone,
    decided_by_user_id uuid,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT guardian_invitation_state_check CHECK ((state = ANY (ARRAY['proposed'::text, 'pending_guardian_approval'::text, 'pending_school_approval'::text, 'active'::text, 'denied'::text, 'revoked'::text, 'expired'::text])))
);


ALTER TABLE public.guardian_invitation OWNER TO rideguard;

--
-- Name: guardian_student_relationship; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.guardian_student_relationship (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    guardian_user_id uuid NOT NULL,
    student_id uuid NOT NULL,
    source text NOT NULL,
    permissions text[] NOT NULL,
    effective_from timestamp with time zone NOT NULL,
    effective_to timestamp with time zone,
    restriction_ref text
);


ALTER TABLE public.guardian_student_relationship OWNER TO rideguard;

--
-- Name: idempotency_record; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.idempotency_record (
    actor_id text NOT NULL,
    route text NOT NULL,
    target text NOT NULL,
    key text NOT NULL,
    request_hash text NOT NULL,
    response_body jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    response_status integer DEFAULT 0 NOT NULL
);


ALTER TABLE public.idempotency_record OWNER TO rideguard;

--
-- Name: import_job; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.import_job (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    created_by_user_id uuid NOT NULL,
    source_filename text,
    checksum_sha256 text NOT NULL,
    importer_version text NOT NULL,
    status text NOT NULL,
    csv_text text NOT NULL,
    preview_json jsonb,
    commit_result_json jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    validated_at timestamp with time zone,
    committed_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT import_job_status_check CHECK ((status = ANY (ARRAY['uploaded'::text, 'validated'::text, 'rejected'::text, 'previewed'::text, 'committed'::text, 'failed'::text])))
);


ALTER TABLE public.import_job OWNER TO rideguard;

--
-- Name: import_row; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.import_row (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    import_job_id uuid NOT NULL,
    row_number integer NOT NULL,
    raw_json jsonb NOT NULL,
    outcome text NOT NULL,
    detail_json jsonb,
    invitation_id uuid,
    CONSTRAINT import_row_outcome_check CHECK ((outcome = ANY (ARRAY['student_create'::text, 'student_update'::text, 'relationship_review'::text, 'noop'::text, 'conflict'::text, 'error'::text, 'skip'::text])))
);


ALTER TABLE public.import_row OWNER TO rideguard;

--
-- Name: inbox_receipt; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.inbox_receipt (
    event_id uuid NOT NULL,
    consumer text NOT NULL,
    processed_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.inbox_receipt OWNER TO rideguard;

--
-- Name: lane; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.lane (
    id text NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    capacity integer DEFAULT 6 NOT NULL
);


ALTER TABLE public.lane OWNER TO rideguard;

--
-- Name: membership; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.membership (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    user_id uuid NOT NULL,
    roles text[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    deactivated_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL
);


ALTER TABLE public.membership OWNER TO rideguard;

--
-- Name: observation; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.observation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid,
    device_id text NOT NULL,
    device_sequence bigint NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    lane_id text,
    observation_type text NOT NULL,
    credential_ref text,
    plate_normalized text,
    plate_jurisdiction text,
    quality double precision,
    evidence_pointer text,
    simulation_mode boolean DEFAULT true NOT NULL,
    loop_occupied boolean,
    visit_id uuid,
    association_conflict boolean DEFAULT false NOT NULL,
    metadata_json jsonb
);


ALTER TABLE public.observation OWNER TO rideguard;

--
-- Name: outbox_event; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.outbox_event (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid,
    aggregate_id text NOT NULL,
    aggregate_version integer NOT NULL,
    event_type text NOT NULL,
    payload jsonb NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    published_at timestamp with time zone
);


ALTER TABLE public.outbox_event OWNER TO rideguard;

--
-- Name: pickup_plan; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.pickup_plan (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    student_id uuid NOT NULL,
    plan_date date NOT NULL,
    method text NOT NULL,
    window_start timestamp with time zone,
    window_end timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT pickup_plan_method_check CHECK ((method = ANY (ARRAY['car'::text, 'bus'::text, 'walker'::text])))
);


ALTER TABLE public.pickup_plan OWNER TO rideguard;

--
-- Name: pickup_plan_change_request; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.pickup_plan_change_request (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    student_id uuid NOT NULL,
    plan_date date NOT NULL,
    requested_by_user_id uuid NOT NULL,
    from_method text,
    to_method text NOT NULL,
    disposition text NOT NULL,
    cutoff_class text NOT NULL,
    reason text,
    decided_by_user_id uuid,
    decided_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cancel_reason text,
    CONSTRAINT pickup_plan_change_request_cutoff_class_check CHECK ((cutoff_class = ANY (ARRAY['within-cutoff'::text, 'cutoff-passed-school-review'::text]))),
    CONSTRAINT pickup_plan_change_request_disposition_check CHECK ((disposition = ANY (ARRAY['applied'::text, 'pending_school_review'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text]))),
    CONSTRAINT pickup_plan_change_request_to_method_check CHECK ((to_method = ANY (ARRAY['car'::text, 'bus'::text, 'walker'::text])))
);


ALTER TABLE public.pickup_plan_change_request OWNER TO rideguard;

--
-- Name: qr_presentation; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.qr_presentation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    delegation_id uuid NOT NULL,
    nonce_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    key_version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.qr_presentation OWNER TO rideguard;

--
-- Name: release_reservation; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.release_reservation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    delegation_id uuid,
    student_id uuid NOT NULL,
    visit_id uuid,
    authorization_revision integer NOT NULL,
    edge_epoch integer NOT NULL,
    idempotency_key text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    release_commit_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    guardian_user_id uuid,
    visit_party_id uuid,
    CONSTRAINT release_reservation_exactly_one_party CHECK ((((delegation_id IS NOT NULL) AND (guardian_user_id IS NULL)) OR ((delegation_id IS NULL) AND (guardian_user_id IS NOT NULL))))
);


ALTER TABLE public.release_reservation OWNER TO rideguard;

--
-- Name: rfid_credential; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.rfid_credential (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    identifier text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    vehicle_id uuid,
    assigned_from timestamp with time zone,
    assigned_to timestamp with time zone
);


ALTER TABLE public.rfid_credential OWNER TO rideguard;

--
-- Name: rg_lock_probe; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.rg_lock_probe (
    id integer NOT NULL,
    val text NOT NULL
);


ALTER TABLE public.rg_lock_probe OWNER TO rideguard;

--
-- Name: school; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.school (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    name text NOT NULL,
    timezone text NOT NULL,
    policy_revision integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.school OWNER TO rideguard;

--
-- Name: session_closure_report; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.session_closure_report (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    closed_by text NOT NULL,
    session_version integer NOT NULL,
    report_json text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.session_closure_report OWNER TO rideguard;

--
-- Name: signal_command; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.signal_command (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    controller_epoch integer NOT NULL,
    desired_movement text NOT NULL,
    expected_state text NOT NULL,
    interlock_evidence_ref text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    issuer text NOT NULL,
    idempotency_key text NOT NULL,
    state text DEFAULT 'proposed'::text NOT NULL,
    CONSTRAINT signal_command_desired_movement_check CHECK ((desired_movement = ANY (ARRAY['hold'::text, 'authorize_exit'::text])))
);


ALTER TABLE public.signal_command OWNER TO rideguard;

--
-- Name: signal_feedback; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.signal_feedback (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    command_id uuid NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    observed_state text NOT NULL
);


ALTER TABLE public.signal_feedback OWNER TO rideguard;

--
-- Name: staff_classroom_assignment; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.staff_classroom_assignment (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    user_id uuid NOT NULL,
    classroom_id text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.staff_classroom_assignment OWNER TO rideguard;

--
-- Name: student; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.student (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    external_id text,
    display_name text NOT NULL,
    classroom_id text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 1 NOT NULL
);


ALTER TABLE public.student OWNER TO rideguard;

--
-- Name: student_dismissal; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.student_dismissal (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    student_id uuid NOT NULL,
    visit_id uuid,
    state text NOT NULL,
    release_commit_id uuid,
    version integer DEFAULT 1 NOT NULL,
    held_responsible_staff_id uuid,
    hold_disposition text,
    hold_reason text,
    retain_safe_disposition text,
    retain_responsible_staff_id uuid
);


ALTER TABLE public.student_dismissal OWNER TO rideguard;

--
-- Name: sync_checkpoint; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.sync_checkpoint (
    consumer text NOT NULL,
    school_id uuid NOT NULL,
    last_sequence bigint NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.sync_checkpoint OWNER TO rideguard;

--
-- Name: tenant; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.tenant (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.tenant OWNER TO rideguard;

--
-- Name: vehicle; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.vehicle (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    plate_jurisdiction text NOT NULL,
    plate_normalized text NOT NULL,
    family_id uuid
);


ALTER TABLE public.vehicle OWNER TO rideguard;

--
-- Name: vehicle_visit; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.vehicle_visit (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    lane_id text,
    vehicle_id uuid,
    family_id uuid,
    state text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.vehicle_visit OWNER TO rideguard;

--
-- Name: visit_disassociation; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.visit_disassociation (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    session_id uuid NOT NULL,
    visit_id uuid NOT NULL,
    actor_id text NOT NULL,
    prior_vehicle_id uuid,
    prior_family_id uuid,
    visit_version integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.visit_disassociation OWNER TO rideguard;

--
-- Name: visit_party; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.visit_party (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    school_id uuid NOT NULL,
    visit_id uuid NOT NULL,
    student_id uuid NOT NULL,
    guardian_user_id uuid,
    delegation_id uuid,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL,
    actor_id uuid NOT NULL,
    actor_role text,
    source text,
    CONSTRAINT visit_party_exactly_one_party CHECK ((((guardian_user_id IS NOT NULL) AND (delegation_id IS NULL)) OR ((guardian_user_id IS NULL) AND (delegation_id IS NOT NULL))))
);


ALTER TABLE public.visit_party OWNER TO rideguard;

--
-- Name: visit_student; Type: TABLE; Schema: public; Owner: rideguard
--

CREATE TABLE public.visit_student (
    visit_id uuid NOT NULL,
    student_id uuid NOT NULL
);


ALTER TABLE public.visit_student OWNER TO rideguard;

--
-- Name: app_user app_user_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);


--
-- Name: audit_event audit_event_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.audit_event
    ADD CONSTRAINT audit_event_pkey PRIMARY KEY (id);


--
-- Name: authorized_driver authorized_driver_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.authorized_driver
    ADD CONSTRAINT authorized_driver_pkey PRIMARY KEY (id);


--
-- Name: batch batch_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch
    ADD CONSTRAINT batch_pkey PRIMARY KEY (id);


--
-- Name: batch_visit batch_visit_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch_visit
    ADD CONSTRAINT batch_visit_pkey PRIMARY KEY (batch_id, visit_id);


--
-- Name: batch_visit batch_visit_visit_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch_visit
    ADD CONSTRAINT batch_visit_visit_id_key UNIQUE (visit_id);


--
-- Name: carpool_approval carpool_approval_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool_approval
    ADD CONSTRAINT carpool_approval_pkey PRIMARY KEY (id);


--
-- Name: carpool_participant carpool_participant_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool_participant
    ADD CONSTRAINT carpool_participant_pkey PRIMARY KEY (carpool_id, student_id);


--
-- Name: carpool carpool_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool
    ADD CONSTRAINT carpool_pkey PRIMARY KEY (id);


--
-- Name: delegation_claim delegation_claim_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation_claim
    ADD CONSTRAINT delegation_claim_pkey PRIMARY KEY (id);


--
-- Name: delegation_claim delegation_claim_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation_claim
    ADD CONSTRAINT delegation_claim_token_hash_key UNIQUE (token_hash);


--
-- Name: delegation delegation_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation
    ADD CONSTRAINT delegation_pkey PRIMARY KEY (id);


--
-- Name: device_health device_health_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.device_health
    ADD CONSTRAINT device_health_pkey PRIMARY KEY (device_id, recorded_at);


--
-- Name: device device_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.device
    ADD CONSTRAINT device_pkey PRIMARY KEY (id);


--
-- Name: dismissal_session dismissal_session_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.dismissal_session
    ADD CONSTRAINT dismissal_session_pkey PRIMARY KEY (id);


--
-- Name: dismissal_session dismissal_session_school_id_school_date_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.dismissal_session
    ADD CONSTRAINT dismissal_session_school_id_school_date_id_key UNIQUE (school_id, school_date, id);


--
-- Name: driver_verification driver_verification_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.driver_verification
    ADD CONSTRAINT driver_verification_pkey PRIMARY KEY (id);


--
-- Name: edge_controller_epoch edge_controller_epoch_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.edge_controller_epoch
    ADD CONSTRAINT edge_controller_epoch_pkey PRIMARY KEY (school_id);


--
-- Name: exception_case exception_case_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_case
    ADD CONSTRAINT exception_case_pkey PRIMARY KEY (id);


--
-- Name: exception_resolution_proposal exception_resolution_proposal_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_resolution_proposal
    ADD CONSTRAINT exception_resolution_proposal_pkey PRIMARY KEY (id);


--
-- Name: exception_secondary_approval exception_secondary_approval_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_secondary_approval
    ADD CONSTRAINT exception_secondary_approval_pkey PRIMARY KEY (id);


--
-- Name: family family_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.family
    ADD CONSTRAINT family_pkey PRIMARY KEY (id);


--
-- Name: guardian_invitation guardian_invitation_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_pkey PRIMARY KEY (id);


--
-- Name: guardian_student_relationship guardian_student_relationship_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_student_relationship
    ADD CONSTRAINT guardian_student_relationship_pkey PRIMARY KEY (id);


--
-- Name: guardian_student_relationship guardian_student_relationship_school_id_guardian_user_id_st_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_student_relationship
    ADD CONSTRAINT guardian_student_relationship_school_id_guardian_user_id_st_key UNIQUE (school_id, guardian_user_id, student_id, effective_from);


--
-- Name: idempotency_record idempotency_record_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.idempotency_record
    ADD CONSTRAINT idempotency_record_pkey PRIMARY KEY (actor_id, route, target, key);


--
-- Name: import_job import_job_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_pkey PRIMARY KEY (id);


--
-- Name: import_row import_row_import_job_id_row_number_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_row
    ADD CONSTRAINT import_row_import_job_id_row_number_key UNIQUE (import_job_id, row_number);


--
-- Name: import_row import_row_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_row
    ADD CONSTRAINT import_row_pkey PRIMARY KEY (id);


--
-- Name: inbox_receipt inbox_receipt_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.inbox_receipt
    ADD CONSTRAINT inbox_receipt_pkey PRIMARY KEY (event_id);


--
-- Name: lane lane_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.lane
    ADD CONSTRAINT lane_pkey PRIMARY KEY (session_id, id);


--
-- Name: membership membership_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_pkey PRIMARY KEY (id);


--
-- Name: membership membership_school_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_school_id_user_id_key UNIQUE (school_id, user_id);


--
-- Name: observation observation_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.observation
    ADD CONSTRAINT observation_pkey PRIMARY KEY (id);


--
-- Name: observation observation_school_id_device_id_device_sequence_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.observation
    ADD CONSTRAINT observation_school_id_device_id_device_sequence_key UNIQUE (school_id, device_id, device_sequence);


--
-- Name: outbox_event outbox_event_event_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.outbox_event
    ADD CONSTRAINT outbox_event_event_id_key UNIQUE (event_id);


--
-- Name: outbox_event outbox_event_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.outbox_event
    ADD CONSTRAINT outbox_event_pkey PRIMARY KEY (id);


--
-- Name: pickup_plan_change_request pickup_plan_change_request_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan_change_request
    ADD CONSTRAINT pickup_plan_change_request_pkey PRIMARY KEY (id);


--
-- Name: pickup_plan pickup_plan_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan
    ADD CONSTRAINT pickup_plan_pkey PRIMARY KEY (id);


--
-- Name: pickup_plan pickup_plan_school_id_student_id_plan_date_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan
    ADD CONSTRAINT pickup_plan_school_id_student_id_plan_date_key UNIQUE (school_id, student_id, plan_date);


--
-- Name: qr_presentation qr_presentation_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.qr_presentation
    ADD CONSTRAINT qr_presentation_pkey PRIMARY KEY (id);


--
-- Name: release_reservation release_reservation_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_pkey PRIMARY KEY (id);


--
-- Name: release_reservation release_reservation_school_id_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_school_id_idempotency_key_key UNIQUE (school_id, idempotency_key);


--
-- Name: rfid_credential rfid_credential_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.rfid_credential
    ADD CONSTRAINT rfid_credential_pkey PRIMARY KEY (id);


--
-- Name: rfid_credential rfid_credential_school_id_identifier_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.rfid_credential
    ADD CONSTRAINT rfid_credential_school_id_identifier_key UNIQUE (school_id, identifier);


--
-- Name: rg_lock_probe rg_lock_probe_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.rg_lock_probe
    ADD CONSTRAINT rg_lock_probe_pkey PRIMARY KEY (id);


--
-- Name: school school_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.school
    ADD CONSTRAINT school_pkey PRIMARY KEY (id);


--
-- Name: school school_tenant_id_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.school
    ADD CONSTRAINT school_tenant_id_id_key UNIQUE (tenant_id, id);


--
-- Name: session_closure_report session_closure_report_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.session_closure_report
    ADD CONSTRAINT session_closure_report_pkey PRIMARY KEY (id);


--
-- Name: signal_command signal_command_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_command
    ADD CONSTRAINT signal_command_pkey PRIMARY KEY (id);


--
-- Name: signal_command signal_command_school_id_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_command
    ADD CONSTRAINT signal_command_school_id_idempotency_key_key UNIQUE (school_id, idempotency_key);


--
-- Name: signal_feedback signal_feedback_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_feedback
    ADD CONSTRAINT signal_feedback_pkey PRIMARY KEY (id);


--
-- Name: staff_classroom_assignment staff_classroom_assignment_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.staff_classroom_assignment
    ADD CONSTRAINT staff_classroom_assignment_pkey PRIMARY KEY (id);


--
-- Name: staff_classroom_assignment staff_classroom_assignment_school_id_user_id_classroom_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.staff_classroom_assignment
    ADD CONSTRAINT staff_classroom_assignment_school_id_user_id_classroom_id_key UNIQUE (school_id, user_id, classroom_id);


--
-- Name: student_dismissal student_dismissal_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_pkey PRIMARY KEY (id);


--
-- Name: student_dismissal student_dismissal_session_id_student_id_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_session_id_student_id_key UNIQUE (session_id, student_id);


--
-- Name: student student_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student
    ADD CONSTRAINT student_pkey PRIMARY KEY (id);


--
-- Name: sync_checkpoint sync_checkpoint_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.sync_checkpoint
    ADD CONSTRAINT sync_checkpoint_pkey PRIMARY KEY (consumer, school_id);


--
-- Name: tenant tenant_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_pkey PRIMARY KEY (id);


--
-- Name: vehicle vehicle_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle
    ADD CONSTRAINT vehicle_pkey PRIMARY KEY (id);


--
-- Name: vehicle vehicle_school_id_plate_jurisdiction_plate_normalized_key; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle
    ADD CONSTRAINT vehicle_school_id_plate_jurisdiction_plate_normalized_key UNIQUE (school_id, plate_jurisdiction, plate_normalized);


--
-- Name: vehicle_visit vehicle_visit_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle_visit
    ADD CONSTRAINT vehicle_visit_pkey PRIMARY KEY (id);


--
-- Name: visit_disassociation visit_disassociation_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_disassociation
    ADD CONSTRAINT visit_disassociation_pkey PRIMARY KEY (id);


--
-- Name: visit_party visit_party_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_pkey PRIMARY KEY (id);


--
-- Name: visit_student visit_student_pkey; Type: CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_student
    ADD CONSTRAINT visit_student_pkey PRIMARY KEY (visit_id, student_id);


--
-- Name: delegation_claim_delegation_id; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX delegation_claim_delegation_id ON public.delegation_claim USING btree (delegation_id);


--
-- Name: delegation_one_active_consumption; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX delegation_one_active_consumption ON public.delegation USING btree (id) WHERE (state = 'consumed'::text);


--
-- Name: exception_resolution_proposal_revision; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX exception_resolution_proposal_revision ON public.exception_resolution_proposal USING btree (exception_id, revision);


--
-- Name: exception_secondary_approval_case; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX exception_secondary_approval_case ON public.exception_secondary_approval USING btree (exception_id, approved_at);


--
-- Name: guardian_invitation_accept_token_hash_uidx; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX guardian_invitation_accept_token_hash_uidx ON public.guardian_invitation USING btree (accept_token_hash) WHERE (accept_token_hash IS NOT NULL);


--
-- Name: guardian_invitation_one_open; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX guardian_invitation_one_open ON public.guardian_invitation USING btree (school_id, guardian_user_id, student_id) WHERE (state = ANY (ARRAY['proposed'::text, 'pending_guardian_approval'::text, 'pending_school_approval'::text]));


--
-- Name: import_job_committed_checksum_uidx; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX import_job_committed_checksum_uidx ON public.import_job USING btree (school_id, checksum_sha256) WHERE (status = 'committed'::text);


--
-- Name: import_job_school_checksum_idx; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX import_job_school_checksum_idx ON public.import_job USING btree (school_id, checksum_sha256);


--
-- Name: pickup_plan_change_request_student_date_idx; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX pickup_plan_change_request_student_date_idx ON public.pickup_plan_change_request USING btree (school_id, student_id, plan_date);


--
-- Name: release_reservation_one_commit; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX release_reservation_one_commit ON public.release_reservation USING btree (release_commit_id) WHERE (release_commit_id IS NOT NULL);


--
-- Name: release_reservation_one_commit_per_visit_student; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX release_reservation_one_commit_per_visit_student ON public.release_reservation USING btree (session_id, student_id, visit_id) WHERE (release_commit_id IS NOT NULL);


--
-- Name: session_closure_report_session; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX session_closure_report_session ON public.session_closure_report USING btree (session_id, created_at);


--
-- Name: student_dismissal_one_handoff; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX student_dismissal_one_handoff ON public.student_dismissal USING btree (session_id, student_id) WHERE (state = 'handed_over'::text);


--
-- Name: visit_disassociation_visit; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX visit_disassociation_visit ON public.visit_disassociation USING btree (visit_id, created_at);


--
-- Name: visit_party_school_visit; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE INDEX visit_party_school_visit ON public.visit_party USING btree (school_id, visit_id);


--
-- Name: visit_party_visit_student; Type: INDEX; Schema: public; Owner: rideguard
--

CREATE UNIQUE INDEX visit_party_visit_student ON public.visit_party USING btree (visit_id, student_id);


--
-- Name: authorized_driver authorized_driver_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.authorized_driver
    ADD CONSTRAINT authorized_driver_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: authorized_driver authorized_driver_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.authorized_driver
    ADD CONSTRAINT authorized_driver_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: authorized_driver authorized_driver_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.authorized_driver
    ADD CONSTRAINT authorized_driver_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: batch batch_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch
    ADD CONSTRAINT batch_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: batch batch_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch
    ADD CONSTRAINT batch_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: batch batch_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch
    ADD CONSTRAINT batch_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: batch_visit batch_visit_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch_visit
    ADD CONSTRAINT batch_visit_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batch(id);


--
-- Name: batch_visit batch_visit_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.batch_visit
    ADD CONSTRAINT batch_visit_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: carpool_approval carpool_approval_carpool_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool_approval
    ADD CONSTRAINT carpool_approval_carpool_id_fkey FOREIGN KEY (carpool_id) REFERENCES public.carpool(id);


--
-- Name: carpool_approval carpool_approval_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool_approval
    ADD CONSTRAINT carpool_approval_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: carpool_participant carpool_participant_carpool_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool_participant
    ADD CONSTRAINT carpool_participant_carpool_id_fkey FOREIGN KEY (carpool_id) REFERENCES public.carpool(id);


--
-- Name: carpool_participant carpool_participant_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool_participant
    ADD CONSTRAINT carpool_participant_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: carpool carpool_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool
    ADD CONSTRAINT carpool_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: carpool carpool_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.carpool
    ADD CONSTRAINT carpool_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: delegation_claim delegation_claim_delegation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation_claim
    ADD CONSTRAINT delegation_claim_delegation_id_fkey FOREIGN KEY (delegation_id) REFERENCES public.delegation(id);


--
-- Name: delegation_claim delegation_claim_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation_claim
    ADD CONSTRAINT delegation_claim_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: delegation_claim delegation_claim_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation_claim
    ADD CONSTRAINT delegation_claim_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: delegation delegation_creator_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation
    ADD CONSTRAINT delegation_creator_user_id_fkey FOREIGN KEY (creator_user_id) REFERENCES public.app_user(id);


--
-- Name: delegation delegation_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation
    ADD CONSTRAINT delegation_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: delegation delegation_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation
    ADD CONSTRAINT delegation_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: delegation delegation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.delegation
    ADD CONSTRAINT delegation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: device_health device_health_device_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.device_health
    ADD CONSTRAINT device_health_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.device(id);


--
-- Name: device device_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.device
    ADD CONSTRAINT device_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: device device_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.device
    ADD CONSTRAINT device_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: dismissal_session dismissal_session_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.dismissal_session
    ADD CONSTRAINT dismissal_session_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: dismissal_session dismissal_session_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.dismissal_session
    ADD CONSTRAINT dismissal_session_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: driver_verification driver_verification_verifier_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.driver_verification
    ADD CONSTRAINT driver_verification_verifier_user_id_fkey FOREIGN KEY (verifier_user_id) REFERENCES public.app_user(id);


--
-- Name: driver_verification driver_verification_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.driver_verification
    ADD CONSTRAINT driver_verification_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: edge_controller_epoch edge_controller_epoch_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.edge_controller_epoch
    ADD CONSTRAINT edge_controller_epoch_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: exception_case exception_case_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_case
    ADD CONSTRAINT exception_case_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: exception_case exception_case_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_case
    ADD CONSTRAINT exception_case_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: exception_case exception_case_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_case
    ADD CONSTRAINT exception_case_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: exception_resolution_proposal exception_resolution_proposal_exception_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_resolution_proposal
    ADD CONSTRAINT exception_resolution_proposal_exception_id_fkey FOREIGN KEY (exception_id) REFERENCES public.exception_case(id);


--
-- Name: exception_resolution_proposal exception_resolution_proposal_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_resolution_proposal
    ADD CONSTRAINT exception_resolution_proposal_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: exception_resolution_proposal exception_resolution_proposal_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_resolution_proposal
    ADD CONSTRAINT exception_resolution_proposal_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: exception_secondary_approval exception_secondary_approval_exception_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_secondary_approval
    ADD CONSTRAINT exception_secondary_approval_exception_id_fkey FOREIGN KEY (exception_id) REFERENCES public.exception_case(id);


--
-- Name: exception_secondary_approval exception_secondary_approval_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_secondary_approval
    ADD CONSTRAINT exception_secondary_approval_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: exception_secondary_approval exception_secondary_approval_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.exception_secondary_approval
    ADD CONSTRAINT exception_secondary_approval_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: family family_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.family
    ADD CONSTRAINT family_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: family family_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.family
    ADD CONSTRAINT family_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: guardian_invitation guardian_invitation_decided_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_decided_by_user_id_fkey FOREIGN KEY (decided_by_user_id) REFERENCES public.app_user(id);


--
-- Name: guardian_invitation guardian_invitation_family_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_family_id_fkey FOREIGN KEY (family_id) REFERENCES public.family(id);


--
-- Name: guardian_invitation guardian_invitation_guardian_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_guardian_user_id_fkey FOREIGN KEY (guardian_user_id) REFERENCES public.app_user(id);


--
-- Name: guardian_invitation guardian_invitation_issued_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_issued_by_user_id_fkey FOREIGN KEY (issued_by_user_id) REFERENCES public.app_user(id);


--
-- Name: guardian_invitation guardian_invitation_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: guardian_invitation guardian_invitation_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: guardian_invitation guardian_invitation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_invitation
    ADD CONSTRAINT guardian_invitation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: guardian_student_relationship guardian_student_relationship_guardian_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_student_relationship
    ADD CONSTRAINT guardian_student_relationship_guardian_user_id_fkey FOREIGN KEY (guardian_user_id) REFERENCES public.app_user(id);


--
-- Name: guardian_student_relationship guardian_student_relationship_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_student_relationship
    ADD CONSTRAINT guardian_student_relationship_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: guardian_student_relationship guardian_student_relationship_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_student_relationship
    ADD CONSTRAINT guardian_student_relationship_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: guardian_student_relationship guardian_student_relationship_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.guardian_student_relationship
    ADD CONSTRAINT guardian_student_relationship_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: import_job import_job_created_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_created_by_user_id_fkey FOREIGN KEY (created_by_user_id) REFERENCES public.app_user(id);


--
-- Name: import_job import_job_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: import_job import_job_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_job
    ADD CONSTRAINT import_job_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: import_row import_row_import_job_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_row
    ADD CONSTRAINT import_row_import_job_id_fkey FOREIGN KEY (import_job_id) REFERENCES public.import_job(id) ON DELETE CASCADE;


--
-- Name: import_row import_row_invitation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.import_row
    ADD CONSTRAINT import_row_invitation_id_fkey FOREIGN KEY (invitation_id) REFERENCES public.guardian_invitation(id);


--
-- Name: lane lane_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.lane
    ADD CONSTRAINT lane_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: lane lane_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.lane
    ADD CONSTRAINT lane_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: membership membership_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: membership membership_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: membership membership_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.membership
    ADD CONSTRAINT membership_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: observation observation_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.observation
    ADD CONSTRAINT observation_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: observation observation_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.observation
    ADD CONSTRAINT observation_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: observation observation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.observation
    ADD CONSTRAINT observation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: observation observation_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.observation
    ADD CONSTRAINT observation_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: pickup_plan_change_request pickup_plan_change_request_decided_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan_change_request
    ADD CONSTRAINT pickup_plan_change_request_decided_by_user_id_fkey FOREIGN KEY (decided_by_user_id) REFERENCES public.app_user(id);


--
-- Name: pickup_plan_change_request pickup_plan_change_request_requested_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan_change_request
    ADD CONSTRAINT pickup_plan_change_request_requested_by_user_id_fkey FOREIGN KEY (requested_by_user_id) REFERENCES public.app_user(id);


--
-- Name: pickup_plan_change_request pickup_plan_change_request_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan_change_request
    ADD CONSTRAINT pickup_plan_change_request_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: pickup_plan_change_request pickup_plan_change_request_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan_change_request
    ADD CONSTRAINT pickup_plan_change_request_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: pickup_plan_change_request pickup_plan_change_request_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan_change_request
    ADD CONSTRAINT pickup_plan_change_request_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: pickup_plan pickup_plan_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan
    ADD CONSTRAINT pickup_plan_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: pickup_plan pickup_plan_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan
    ADD CONSTRAINT pickup_plan_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: pickup_plan pickup_plan_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.pickup_plan
    ADD CONSTRAINT pickup_plan_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: qr_presentation qr_presentation_delegation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.qr_presentation
    ADD CONSTRAINT qr_presentation_delegation_id_fkey FOREIGN KEY (delegation_id) REFERENCES public.delegation(id);


--
-- Name: release_reservation release_reservation_delegation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_delegation_id_fkey FOREIGN KEY (delegation_id) REFERENCES public.delegation(id);


--
-- Name: release_reservation release_reservation_guardian_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_guardian_user_id_fkey FOREIGN KEY (guardian_user_id) REFERENCES public.app_user(id);


--
-- Name: release_reservation release_reservation_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: release_reservation release_reservation_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: release_reservation release_reservation_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: release_reservation release_reservation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: release_reservation release_reservation_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: release_reservation release_reservation_visit_party_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.release_reservation
    ADD CONSTRAINT release_reservation_visit_party_id_fkey FOREIGN KEY (visit_party_id) REFERENCES public.visit_party(id);


--
-- Name: rfid_credential rfid_credential_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.rfid_credential
    ADD CONSTRAINT rfid_credential_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: rfid_credential rfid_credential_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.rfid_credential
    ADD CONSTRAINT rfid_credential_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: rfid_credential rfid_credential_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.rfid_credential
    ADD CONSTRAINT rfid_credential_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicle(id);


--
-- Name: school school_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.school
    ADD CONSTRAINT school_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: session_closure_report session_closure_report_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.session_closure_report
    ADD CONSTRAINT session_closure_report_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: session_closure_report session_closure_report_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.session_closure_report
    ADD CONSTRAINT session_closure_report_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: session_closure_report session_closure_report_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.session_closure_report
    ADD CONSTRAINT session_closure_report_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: signal_command signal_command_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_command
    ADD CONSTRAINT signal_command_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batch(id);


--
-- Name: signal_command signal_command_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_command
    ADD CONSTRAINT signal_command_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: signal_command signal_command_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_command
    ADD CONSTRAINT signal_command_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: signal_command signal_command_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_command
    ADD CONSTRAINT signal_command_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: signal_feedback signal_feedback_command_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.signal_feedback
    ADD CONSTRAINT signal_feedback_command_id_fkey FOREIGN KEY (command_id) REFERENCES public.signal_command(id);


--
-- Name: staff_classroom_assignment staff_classroom_assignment_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.staff_classroom_assignment
    ADD CONSTRAINT staff_classroom_assignment_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: staff_classroom_assignment staff_classroom_assignment_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.staff_classroom_assignment
    ADD CONSTRAINT staff_classroom_assignment_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: staff_classroom_assignment staff_classroom_assignment_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.staff_classroom_assignment
    ADD CONSTRAINT staff_classroom_assignment_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: student_dismissal student_dismissal_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: student_dismissal student_dismissal_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: student_dismissal student_dismissal_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: student_dismissal student_dismissal_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: student_dismissal student_dismissal_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student_dismissal
    ADD CONSTRAINT student_dismissal_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: student student_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student
    ADD CONSTRAINT student_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: student student_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.student
    ADD CONSTRAINT student_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: vehicle vehicle_family_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle
    ADD CONSTRAINT vehicle_family_id_fkey FOREIGN KEY (family_id) REFERENCES public.family(id);


--
-- Name: vehicle vehicle_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle
    ADD CONSTRAINT vehicle_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: vehicle vehicle_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle
    ADD CONSTRAINT vehicle_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: vehicle_visit vehicle_visit_family_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle_visit
    ADD CONSTRAINT vehicle_visit_family_id_fkey FOREIGN KEY (family_id) REFERENCES public.family(id);


--
-- Name: vehicle_visit vehicle_visit_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle_visit
    ADD CONSTRAINT vehicle_visit_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: vehicle_visit vehicle_visit_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle_visit
    ADD CONSTRAINT vehicle_visit_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: vehicle_visit vehicle_visit_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle_visit
    ADD CONSTRAINT vehicle_visit_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: vehicle_visit vehicle_visit_vehicle_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.vehicle_visit
    ADD CONSTRAINT vehicle_visit_vehicle_id_fkey FOREIGN KEY (vehicle_id) REFERENCES public.vehicle(id);


--
-- Name: visit_disassociation visit_disassociation_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_disassociation
    ADD CONSTRAINT visit_disassociation_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: visit_disassociation visit_disassociation_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_disassociation
    ADD CONSTRAINT visit_disassociation_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.dismissal_session(id);


--
-- Name: visit_disassociation visit_disassociation_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_disassociation
    ADD CONSTRAINT visit_disassociation_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: visit_disassociation visit_disassociation_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_disassociation
    ADD CONSTRAINT visit_disassociation_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: visit_party visit_party_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.app_user(id);


--
-- Name: visit_party visit_party_delegation_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_delegation_id_fkey FOREIGN KEY (delegation_id) REFERENCES public.delegation(id);


--
-- Name: visit_party visit_party_guardian_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_guardian_user_id_fkey FOREIGN KEY (guardian_user_id) REFERENCES public.app_user(id);


--
-- Name: visit_party visit_party_school_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.school(id);


--
-- Name: visit_party visit_party_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: visit_party visit_party_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);


--
-- Name: visit_party visit_party_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_party
    ADD CONSTRAINT visit_party_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- Name: visit_student visit_student_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_student
    ADD CONSTRAINT visit_student_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.student(id);


--
-- Name: visit_student visit_student_visit_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: rideguard
--

ALTER TABLE ONLY public.visit_student
    ADD CONSTRAINT visit_student_visit_id_fkey FOREIGN KEY (visit_id) REFERENCES public.vehicle_visit(id);


--
-- PostgreSQL database dump complete
--

\unrestrict SDBSKdlR28FuD7doW8LThwExgaFasgndTWmc0ZBxNsydWNgxHus3d3nge2fJuXA

