import { supabase } from './supabase';

export type UserRole = 'admin' | 'cybersecurity_team' | 'data_governance_team' | 'control_owner' | 'nca_external_auditor' | 'nudee_owner' | 'cyber_director' | 'data_director';

export type AuthProfile = {
  role: UserRole;
  is_active: boolean;
  display_name: string | null;
};

const validRoles: UserRole[] = ['admin', 'cybersecurity_team', 'data_governance_team', 'control_owner', 'nca_external_auditor', 'nudee_owner', 'cyber_director', 'data_director'];

export function hasRole(role: UserRole, allowedRoles?: readonly UserRole[]) {
  return !allowedRoles?.length || allowedRoles.includes(role);
}

export async function requireProfile(allowedRoles?: readonly UserRole[]) {
  const path = typeof window === 'undefined' ? '/' : window.location.pathname;
  const dataSpace = path.startsWith('/data-governance') || path.startsWith('/login/data');
  const unscoped = ['/', '/login', '/workspace', '/activate'].includes(path);
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) throw new Error('يرجى تسجيل الدخول.');

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('role,is_active,display_name,cyber_role,cyber_active,data_role,data_active')
    .eq('user_id', user.id)
    .single();

  if (
    profileError ||
    !profile?.is_active ||
    !validRoles.includes(profile.role as UserRole)
  ) {
    throw new Error('الحساب غير نشط أو لا يملك صلاحية الدخول.');
  }

  const scopedRole = dataSpace ? profile.data_role : profile.cyber_role;
  const scopedActive = dataSpace ? profile.data_active : profile.cyber_active;
  if (!unscoped && (!scopedActive || !validRoles.includes(scopedRole))) {
    throw new Error('حسابك غير مخوّل بالدخول إلى هذه المساحة.');
  }
  const typedProfile: AuthProfile = {
    role: (unscoped ? profile.role : scopedRole) as UserRole,
    is_active: Boolean(profile.is_active),
    display_name: profile.display_name ?? null,
  };

  if (!hasRole(typedProfile.role, allowedRoles)) {
    throw new Error('لا تملك الصلاحية للوصول إلى هذه الصفحة.');
  }

  return { user, profile: typedProfile };
}
