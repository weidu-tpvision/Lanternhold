import * as THREE from 'three';
import {
  float,
  lightPosition,
  mix,
  reference,
  renderGroup,
  shadowPositionWorld,
  transformedNormalWorld,
} from 'three/tsl';
import { type NodeBuilder, PointLightNode } from 'three/webgpu';

interface ShadowNodeBuilderLike extends NodeBuilder {
  createRenderTarget(width: number, height: number): THREE.RenderTarget;
}

interface PointShadowNodeLike {
  light: THREE.PointLight;
  shadow: Omit<THREE.PointLightShadow, 'map'> & {
    filterNode?: unknown;
    map: THREE.RenderTarget | null;
  };
  shadowMap: THREE.RenderTarget | null;
  setupShadow: (builder: ShadowNodeBuilderLike) => unknown;
  setupShadowCoord: (builder: ShadowNodeBuilderLike, shadowPosition: unknown) => unknown;
  getShadowFilterFn: (type: THREE.ShadowMapType | null) => unknown;
  setupShadowFilter: (
    builder: ShadowNodeBuilderLike,
    inputs: {
      filterFn: unknown;
      shadowTexture: THREE.Texture;
      depthTexture: THREE.DepthTexture;
      shadowCoord: unknown;
      shadow: PointShadowNodeLike['shadow'];
    },
  ) => ReturnType<typeof float>;
}

export class OpaquePointLightNode extends PointLightNode {
  override setupShadowNode() {
    const pointShadowNode = super.setupShadowNode();
    // Three.js r174 passes the light-relative 3D vector into the shadow color texture lookup.
    // The depth filter maps that vector to atlas UVs, so use its result for opaque casters.
    const shadowNodeImpl = pointShadowNode as unknown as PointShadowNodeLike;
    shadowNodeImpl.setupShadow = function (
      this: PointShadowNodeLike,
      builder: ShadowNodeBuilderLike,
    ) {
      const { renderer } = builder;
      const { light, shadow } = this;

      const depthTexture = new THREE.DepthTexture(shadow.mapSize.width, shadow.mapSize.height);
      depthTexture.compareFunction = THREE.LessCompare;

      const shadowMap = builder.createRenderTarget(shadow.mapSize.width, shadow.mapSize.height);
      shadowMap.depthTexture = depthTexture;

      shadow.camera.updateProjectionMatrix();

      const shadowIntensity = (
        reference('intensity', 'float', shadow) as unknown as {
          setGroup: (group: typeof renderGroup) => ReturnType<typeof float>;
        }
      ).setGroup(renderGroup);
      const normalBias = (
        reference('normalBias', 'float', shadow) as unknown as {
          setGroup: (group: typeof renderGroup) => ReturnType<typeof float>;
        }
      ).setGroup(renderGroup);

      const shadowPosition = shadowPositionWorld
        .add(transformedNormalWorld.mul(normalBias))
        .sub(lightPosition(light));
      const shadowCoord = this.setupShadowCoord(builder, shadowPosition);
      const filterFn = shadow.filterNode || this.getShadowFilterFn(renderer.shadowMap.type) || null;
      if (filterFn === null) {
        throw new Error('THREE.WebGPURenderer: Shadow map type not supported yet.');
      }

      const shadowNode = this.setupShadowFilter(builder, {
        filterFn,
        shadowTexture: shadowMap.texture,
        depthTexture,
        shadowCoord,
        shadow,
      });

      this.shadowMap = shadowMap;
      this.shadow.map = shadowMap;

      return mix(float(1), shadowNode, shadowIntensity).toVar();
    };
    return pointShadowNode;
  }
}
