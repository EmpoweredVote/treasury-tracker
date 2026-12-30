-- Accept the 14 civic_spaces community functions into the anon-EXECUTE baseline.
--
-- civic-spaces shipped private communities between 2026-12-28 and 2026-12-30
-- (its migrations 20261229010200, 20261229010300, 20261229020100, 20261229020200).
-- Without these rows the weekly sweep reports all 14 as NEW EXPOSURE, and a real
-- new exposure would hide behind that failure.
--
-- None is callable by anon. Measured on prod 2026-12-30: each acl is
-- {postgres=X, authenticated=X} (no PUBLIC, no anon), and these 14 were the only
-- functions missing from the baseline. Every full body was read the same day: each
-- resolves the caller from the JWT and refuses, or answers only about, that caller.
--
-- accepted_anon_exec = false: a later anon grant must fail the sweep.
-- Signature is the scanner's own text, argument names included (the join key).

INSERT INTO treasury.anon_execute_baseline (signature, reason, accepted_anon_exec) VALUES
  ('civic_spaces.accept_community_invite(p_invite_id uuid)',
   'Belongs to civic-spaces (communities): the invited member accepts their own pending invite and joins. Keyed on the caller; anyone else gets forbidden; suspended accounts refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.admin_list_communities(p_search text, p_limit integer, p_offset integer)',
   'Belongs to civic-spaces (communities): lists every community with its counts. Super admins only. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.appoint_community_moderator(p_community_id uuid, p_user_id text)',
   'Belongs to civic-spaces (communities): appoints an existing member as moderator. Moderators of that community and platform moderators only; suspended accounts refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.community_invite_list(p_community_id uuid, p_limit integer, p_offset integer)',
   'Belongs to civic-spaces (communities): lists the invites of one community. Moderators of that community and platform moderators only. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.community_moderator_names(p_community_id uuid)',
   'Belongs to civic-spaces (communities): display names of one community''s moderators. Members of that community and platform moderators only. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.community_roster(p_community_id uuid, p_search text, p_limit integer, p_offset integer)',
   'Belongs to civic-spaces (communities): member list of one community. Moderators only, unless the community sets roster_visibility = members, then its members too. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.create_community(p_name text, p_slug text, p_tagline text, p_first_moderator text)',
   'Belongs to civic-spaces (communities): creates a community with its first moderator. Super admins only. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.decline_community_invite(p_invite_id uuid)',
   'Belongs to civic-spaces (communities): the invited member declines their own pending invite. Keyed on the caller; anyone else gets forbidden. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.invite_to_community(p_community_id uuid, p_invitee_id text)',
   'Belongs to civic-spaces (communities): invites a member. Moderators of that community holding can_invite and platform moderators only; suspended accounts refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.leave_community(p_community_id uuid)',
   'Belongs to civic-spaces (communities): the caller ends their own membership. Changes no other member; the last moderator is refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.my_community_invites()',
   'Belongs to civic-spaces (communities): the caller''s own pending invites. Zero arguments, answers only about the caller. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.remove_community_moderator(p_community_id uuid, p_user_id text)',
   'Belongs to civic-spaces (communities): removes a moderator role. Moderators of that community and platform moderators only; the last moderator is refused; suspended accounts refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.revoke_community_invite(p_invite_id uuid)',
   'Belongs to civic-spaces (communities): withdraws a pending invite. Moderators of the invite''s own community and platform moderators only; suspended accounts refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false),
  ('civic_spaces.set_moderator_can_invite(p_community_id uuid, p_user_id text, p_can_invite boolean)',
   'Belongs to civic-spaces (communities): turns a moderator''s invite right on or off. Moderators of that community and platform moderators only; a community moderator cannot change their own; suspended accounts refused. SECURITY DEFINER, granted to authenticated only (measured 2026-12-30). Governed by that repo. Accepted 2026-12-30 so this sweep alerts on CHANGE.',
   false)
ON CONFLICT (signature) DO NOTHING;

-- Apply-time check: each row must match a function the scanner reports, and
-- none may be anon-callable.
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY[
    'civic_spaces.accept_community_invite(p_invite_id uuid)',
    'civic_spaces.admin_list_communities(p_search text, p_limit integer, p_offset integer)',
    'civic_spaces.appoint_community_moderator(p_community_id uuid, p_user_id text)',
    'civic_spaces.community_invite_list(p_community_id uuid, p_limit integer, p_offset integer)',
    'civic_spaces.community_moderator_names(p_community_id uuid)',
    'civic_spaces.community_roster(p_community_id uuid, p_search text, p_limit integer, p_offset integer)',
    'civic_spaces.create_community(p_name text, p_slug text, p_tagline text, p_first_moderator text)',
    'civic_spaces.decline_community_invite(p_invite_id uuid)',
    'civic_spaces.invite_to_community(p_community_id uuid, p_invitee_id text)',
    'civic_spaces.leave_community(p_community_id uuid)',
    'civic_spaces.my_community_invites()',
    'civic_spaces.remove_community_moderator(p_community_id uuid, p_user_id text)',
    'civic_spaces.revoke_community_invite(p_invite_id uuid)',
    'civic_spaces.set_moderator_can_invite(p_community_id uuid, p_user_id text, p_can_invite boolean)'] LOOP
    IF NOT EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = s) THEN
      RAISE EXCEPTION 'baseline row matches no live anon-executable function: %', s;
    END IF;
    IF EXISTS (SELECT 1 FROM treasury.anon_executable_functions() f WHERE f.signature = s AND f.anon_exec) THEN
      RAISE EXCEPTION 'function is EXECUTE-able by anon; this file accepts authenticated-only: %', s;
    END IF;
  END LOOP;
END $$;
