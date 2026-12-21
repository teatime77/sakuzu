
export enum ShapeMode {
    none,
    depend,
    target = 4,
    target1,
    target2,
}

export enum LineKind {
    line = 0,
    ray  = 1,
    ray_reverse = 2,
    line_segment = 3
}

export enum TriangleCongruenceReason {
    none,
    side_side_side,
    side_angle_side,
    angle_side_angle,
};

export enum ShapeEquationReason {
    none = 50,
    sum_of_angles_is_pi,
    sum_of_angles_is_equal,
    sum_of_lengths_is_equal,
    sum_of_interior_angles_of_triangle_is_pi,
    sum_of_interior_angles_of_quadrilateral_is_2pi,
    exterior_angle_theorem,
}

export enum LengthEqualityReason {
    none = 100,
    radii_equal,
    common_circle,
    congruent_triangles = 105,
    equivalence_class = 108,
};

export enum AngleEqualityReason {
    none = 200,
    // Preserve recorded reason values after removing retired reasons.
    congruent_triangles = 204,
    similar_triangles = 206,
}

export enum TriangleSimilarityReason {
    none = 700,
    two_equal_angle_pairs,
};

console.log(`Loaded: enums`);
