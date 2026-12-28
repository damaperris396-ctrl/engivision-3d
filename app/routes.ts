import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("login", "routes/login.tsx"),
  route("signup", "routes/signup.tsx"),
  route("community", "routes/community.tsx"),
  route("projects", "routes/projects.tsx"),
  route("visualizer/:id", "routes/visualizer.$id.tsx"),
  route("admin", "routes/admin.tsx"),
  route("social", "routes/social.tsx"),
  route("mechanic", "routes/mechanic.tsx"),
  route("studio", "routes/studio.tsx"),
  route("pricing", "routes/pricing.tsx"),
  route("privacy", "routes/legal.privacy.tsx"),
  route("terms", "routes/legal.terms.tsx"),
  route("refund-policy", "routes/legal.refund.tsx"),
  route("cookies", "routes/legal.cookies.tsx"),
] satisfies RouteConfig;