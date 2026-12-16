import { useCallback } from 'react';
import * as router from 'react-router-dom';
import { withBusiness } from './business.tsx';

/*
 * Links and navigation that put the business in the address: to="/rules/new" goes to /rules/pamb/new
 * (D-088). Use these, never the ones in react-router-dom, whose links would miss it.
 */
type To<P> = Omit<P, 'to'> & { to: string };
export const Link = (p: To<router.LinkProps>) => <router.Link {...p} to={withBusiness(p.to)} />;
export const NavLink = (p: To<router.NavLinkProps>) => <router.NavLink {...p} to={withBusiness(p.to)} />;
export const Navigate = (p: To<router.NavigateProps>) => <router.Navigate {...p} to={withBusiness(p.to)} />;
export function useNavigate() {
  const nav = router.useNavigate();
  return useCallback((to: string, options?: router.NavigateOptions) => nav(withBusiness(to), options), [nav]);
}
