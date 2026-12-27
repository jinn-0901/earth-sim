#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ProceduralMeshComponent.h"
#include "Materials/MaterialInterface.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "EarthSimCityActor.generated.h"

UCLASS()
class EARTHSIM_API AEarthSimCityActor : public AActor
{
    GENERATED_BODY()

public:
    AEarthSimCityActor();

    UPROPERTY(EditAnywhere, Category="EARTH SIM|Location")
    double Latitude = 37.5446;

    UPROPERTY(EditAnywhere, Category="EARTH SIM|Location")
    double Longitude = 127.0562;

    UPROPERTY(EditAnywhere, Category="EARTH SIM|Location", meta=(ClampMin="200", ClampMax="3000"))
    float WorldRadiusMeters = 700.0f;

    UPROPERTY(EditAnywhere, Category="EARTH SIM|Materials")
    TObjectPtr<UMaterialInterface> BuildingMaterial;

    UPROPERTY(EditAnywhere, Category="EARTH SIM|Materials")
    TObjectPtr<UMaterialInterface> RoadMaterial;

    UPROPERTY(EditAnywhere, Category="EARTH SIM|Materials")
    TObjectPtr<UMaterialInterface> GroundMaterial;

protected:
    virtual void BeginPlay() override;

private:
    UPROPERTY(VisibleAnywhere)
    TObjectPtr<UProceduralMeshComponent> CityMesh;\n\n    UPROPERTY() TObjectPtr<UDirectionalLightComponent> SunLight;\n    UPROPERTY() TObjectPtr<USkyLightComponent> SkyLight;\n    UPROPERTY() TObjectPtr<USkyAtmosphereComponent> SkyAtmosphere;\n    UPROPERTY() TObjectPtr<UExponentialHeightFogComponent> HeightFog;

    int32 NextSection = 0;
    void RequestOpenStreetMap();
    void BuildFromOverpass(const TSharedPtr<class FJsonObject>& Root);
    void AddBuilding(const TArray<FVector2D>& Polygon, float HeightMeters);
    void AddRoad(const TArray<FVector2D>& Points, float WidthMeters);
    void AddGround();
    FVector ToWorld(double Lat, double Lon) const;
    UMaterialInterface* ResolveMaterial(UMaterialInterface* Preferred) const;
};