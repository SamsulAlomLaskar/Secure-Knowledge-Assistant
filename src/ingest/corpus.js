/**
 * Allow-list of policy files that may be ingested. Test questions and the assessment
 * brief in the same folder are intentionally excluded.
 */
export const CORPUS_FILES = Object.freeze([
  'hr_leave_policy_v1.md',
  'hr_leave_policy_v2.md',
  'hr_salary_bands.md',
  'hr_disciplinary_process.md',
  'finance_expense_policy.md',
  'finance_budget_approval.md',
  'finance_audit_checklist.md',
  'all_code_of_conduct.md',
  'all_it_security_handbook.md',
  'all_office_holiday_list.md',
  'all_incident_runbook.md',
  'employee_handbook.md',
]);

export const TEAMS = Object.freeze(['hr', 'finance', 'all']);
