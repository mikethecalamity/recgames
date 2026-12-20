/** Public addresses: the main league's seasons live right under the organization. */
export const publicSeasonPath = (orgSlug: string, league: { slug: string; is_main: boolean }, seasonSlug: string) =>
  league.is_main ? `/${orgSlug}/${seasonSlug}` : `/${orgSlug}/${league.slug}/${seasonSlug}`;
export const publicLeaguePath = (orgSlug: string, league: { slug: string; is_main: boolean }) =>
  league.is_main ? `/${orgSlug}` : `/${orgSlug}/${league.slug}`;
