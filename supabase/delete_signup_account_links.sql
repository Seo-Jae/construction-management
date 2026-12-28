-- Only account-owned signup links may follow the existing ON DELETE CASCADE.
-- Keep the deployed function's authorization, audit, and business-data checks.
do $migration$
declare
  original text := pg_get_functiondef('public.admin_delete_user_account(uuid,text)'::regprocedure);
  marker text := $where$and target_column.attname = 'id'$where$;
  clause text := $where$
      and not (
        reference_constraint.confdeltype = 'c'
        and (reference_table.relname, reference_column.attname) in (
          ('signup_project_requests', 'applicant'),
          ('signup_project_owners', 'applicant'),
          ('signup_review_delegates', 'reviewer')
        )
      )$where$;
begin
  if strpos(original,clause)>0 then return; end if;
  if array_length(string_to_array(original,marker),1) <> 2 then
    raise exception 'Unexpected admin_delete_user_account definition';
  end if;
  execute replace(original,marker,marker || clause);
end $migration$;
