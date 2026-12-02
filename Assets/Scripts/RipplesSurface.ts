// RipplesSurface - plain class (not a component): the flat coordinate system of one tappable surface.
// "Surface coordinates": x and z run along the surface, y is the height out of it. The probe, the obstacles, the wave
// field and the crash all do their maths in these, so a wall or a slope behaves exactly like a table.
// The table and every level real surface share WORLD, where surface coordinates ARE world coordinates.
// Must not: draw anything, or decide anchor logic.

export class Surface {
  private inverse: quat

  /**
   * @param id 0 = WORLD, otherwise unique per surface
   * @param origin world position of surface coordinate (0, 0, 0)
   * @param rotation turns surface axes into world axes (local +Y = out of the surface)
   */
  constructor(readonly id: number, readonly origin: vec3, readonly rotation: quat) {
    this.inverse = rotation.invert()
  }

  static readonly WORLD = new Surface(0, vec3.zero(), quat.quatIdentity())

  /** Out of the surface, in the world. */
  get normal(): vec3 {
    return this.rotation.multiplyVec3(vec3.up())
  }

  toWorld(p: vec3): vec3 {
    return this.rotation.multiplyVec3(p).add(this.origin)
  }

  toSurface(world: vec3): vec3 {
    return this.inverse.multiplyVec3(world.sub(this.origin))
  }

  /** A world direction in surface coordinates. */
  directionToSurface(world: vec3): vec3 {
    return this.inverse.multiplyVec3(world)
  }
}
