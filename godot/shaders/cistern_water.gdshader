shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, specular_schlick_ggx;

uniform vec4 shallow_color : source_color = vec4(0.18, 0.72, 0.92, 0.92);
uniform vec4 deep_color : source_color = vec4(0.06, 0.28, 0.48, 0.96);
uniform vec4 foam_color : source_color = vec4(0.68, 0.94, 1.0, 1.0);
uniform float wave_speed = 1.4;
uniform float wave_scale = 2.8;

void vertex() {
	float t = TIME * wave_speed;
	float w1 = sin(VERTEX.x * wave_scale + t) * cos(VERTEX.z * wave_scale * 0.8 - t * 0.7);
	float w2 = sin((VERTEX.x - VERTEX.z) * wave_scale * 1.4 + t * 1.3);
	VERTEX.y += (w1 * 0.022 + w2 * 0.012);
}

void fragment() {
	float t = TIME * wave_speed;
	vec2 p = UV * 6.0;
	float caustic_a = sin(p.x * 2.1 + t) * cos(p.y * 2.3 - t * 0.8);
	float caustic_b = sin((p.x + p.y) * 2.7 - t * 1.2);
	float caustic = smoothstep(0.35, 0.92, (caustic_a + caustic_b) * 0.5 + 0.5);

	float fresnel = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
	vec3 base_col = mix(deep_color.rgb, shallow_color.rgb, 0.45 + caustic * 0.55);
	ALBEDO = mix(base_col, foam_color.rgb, fresnel * 0.45 + caustic * 0.22);
	ROUGHNESS = 0.08;
	METALLIC = 0.12;
	SPECULAR = 0.85;
	EMISSION = mix(shallow_color.rgb * 0.35, foam_color.rgb * 0.55, caustic) * (0.65 + fresnel * 0.5);
	ALPHA = 0.92;
}
