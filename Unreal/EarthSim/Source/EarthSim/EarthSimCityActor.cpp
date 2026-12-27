#include "EarthSimCityActor.h"

#include "HttpModule.h"
#include "GenericPlatform/GenericPlatformHttp.h"
#include "Async/Async.h"
#include "Interfaces/IHttpResponse.h"
#include "Json.h"
#include "JsonUtilities.h"
#include "Engine/World.h"
#include "Materials/Material.h"
#include "UObject/ConstructorHelpers.h"

AEarthSimCityActor::AEarthSimCityActor()
{
    PrimaryActorTick.bCanEverTick = false;
    CityMesh = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("CityMesh"));
    SetRootComponent(CityMesh);
    CityMesh->bUseAsyncCooking = true;
    SunLight = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("SunLight"));
    SunLight->SetupAttachment(RootComponent);
    SunLight->SetIntensity(100000.0f);
    SunLight->SetAtmosphereSunLight(true);
    SunLight->SetCastShadows(true);
    SunLight->SetRelativeRotation(FRotator(-42.0f, -35.0f, 0.0f));
    SkyLight = CreateDefaultSubobject<USkyLightComponent>(TEXT("SkyLight"));
    SkyLight->SetupAttachment(RootComponent);
    SkyLight->SetMobility(EComponentMobility::Movable);
    SkyLight->SetIntensity(1.15f);
    SkyLight->SetRealTimeCapture(true);
    SkyAtmosphere = CreateDefaultSubobject<USkyAtmosphereComponent>(TEXT("SkyAtmosphere"));
    SkyAtmosphere->SetupAttachment(RootComponent);
    HeightFog = CreateDefaultSubobject<UExponentialHeightFogComponent>(TEXT("HeightFog"));
    HeightFog->SetupAttachment(RootComponent);
    HeightFog->FogDensity = 0.008f;
    HeightFog->FogHeightFalloff = 0.22f;
    CityMesh->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
}

void AEarthSimCityActor::BeginPlay()
{
    Super::BeginPlay();
    AddGround();
    RequestOpenStreetMap();
}

FVector AEarthSimCityActor::ToWorld(double Lat, double Lon) const
{
    const double X = (Lon - Longitude) * 111320.0 * FMath::Cos(FMath::DegreesToRadians(Latitude));
    const double Y = (Lat - Latitude) * 111320.0;
    return FVector(X * 100.0, Y * 100.0, 0.0);
}

UMaterialInterface* AEarthSimCityActor::ResolveMaterial(UMaterialInterface* Preferred) const
{
    return Preferred ? Preferred : UMaterial::GetDefaultMaterial(MD_Surface);
}

void AEarthSimCityActor::AddGround()
{
    const float Half = WorldRadiusMeters * 100.0f;
    TArray<FVector> Vertices = {
        FVector(-Half, -Half, -8), FVector(Half, -Half, -8),
        FVector(Half, Half, -8), FVector(-Half, Half, -8)
    };
    TArray<int32> Triangles = {0, 1, 2, 0, 2, 3};
    TArray<FVector> Normals;
    TArray<FVector2D> UVs = {FVector2D(0,0), FVector2D(24,0), FVector2D(24,24), FVector2D(0,24)};
    TArray<FColor> Colors;
    TArray<FProcMeshTangent> Tangents;
    for (int32 i = 0; i < 4; ++i) Colors.Add(FColor(105, 115, 94));
    CityMesh->CreateMeshSection(NextSection++, Vertices, Triangles, Normals, UVs, Colors, Tangents, false);
    CityMesh->SetMaterial(0, ResolveMaterial(GroundMaterial));
}

void AEarthSimCityActor::RequestOpenStreetMap()
{
    const double LatSpan = WorldRadiusMeters / 111320.0;
    const double LonSpan = WorldRadiusMeters / (111320.0 * FMath::Max(0.25, FMath::Cos(FMath::DegreesToRadians(Latitude))));
    const FString BBox = FString::Printf(TEXT("%.7f,%.7f,%.7f,%.7f"),
        Latitude - LatSpan, Longitude - LonSpan, Latitude + LatSpan, Longitude + LonSpan);
    const FString Query = FString::Printf(
        TEXT("[out:json][timeout:35];(way[\"building\"](%s);way[\"highway\"](%s););out body geom;"),
        *BBox, *BBox);
    const FString Url = TEXT("https://overpass-api.de/api/interpreter?data=") + FGenericPlatformHttp::UrlEncode(Query);

    TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
    Request->SetURL(Url);
    Request->SetVerb(TEXT("GET"));
    Request->SetHeader(TEXT("Accept"), TEXT("application/json"));
    Request->SetTimeout(45.0f);
    Request->OnProcessRequestComplete().BindLambda(
        [WeakThis = TWeakObjectPtr<AEarthSimCityActor>(this)](FHttpRequestPtr Req, FHttpResponsePtr Response, bool bConnected)
        {
            if (!WeakThis.IsValid() || !bConnected || !Response.IsValid() || Response->GetResponseCode() != 200) return;
            TSharedPtr<FJsonObject> Json;
            const TSharedRef<TJsonReader<>> Reader = TJsonReaderFactory<>::Create(Response->GetContentAsString());
            if (FJsonSerializer::Deserialize(Reader, Json) && Json.IsValid())
            {
                AsyncTask(ENamedThreads::GameThread, [WeakThis, Json]()
                {
                    if (WeakThis.IsValid()) WeakThis->BuildFromOverpass(Json);
                });
            }
        });
    Request->ProcessRequest();
}

void AEarthSimCityActor::BuildFromOverpass(const TSharedPtr<FJsonObject>& Root)
{
    const TArray<TSharedPtr<FJsonValue>>* Elements = nullptr;
    if (!Root.IsValid() || !Root->TryGetArrayField(TEXT("elements"), Elements)) return;

    for (const TSharedPtr<FJsonValue>& ElementValue : *Elements)
    {
        const TSharedPtr<FJsonObject> Element = ElementValue->AsObject();
        if (!Element.IsValid()) continue;

        const TSharedPtr<FJsonObject>* TagsPtr = nullptr;
        if (!Element->TryGetObjectField(TEXT("tags"), TagsPtr) || !TagsPtr || !TagsPtr->IsValid()) continue;
        const TSharedPtr<FJsonObject> Tags = *TagsPtr;

        const TArray<TSharedPtr<FJsonValue>>* Geometry = nullptr;
        if (!Element->TryGetArrayField(TEXT("geometry"), Geometry) || !Geometry || Geometry->Num() < 2) continue;

        TArray<FVector2D> Points;
        Points.Reserve(Geometry->Num());
        for (const TSharedPtr<FJsonValue>& PointValue : *Geometry)
        {
            const TSharedPtr<FJsonObject> Point = PointValue->AsObject();
            if (!Point.IsValid()) continue;
            double Lat = 0.0, Lon = 0.0;
            if (Point->TryGetNumberField(TEXT("lat"), Lat) && Point->TryGetNumberField(TEXT("lon"), Lon))
            {
                const FVector P = ToWorld(Lat, Lon);
                Points.Add(FVector2D(P.X, P.Y));
            }
        }
        if (Points.Num() < 2) continue;

        FString BuildingType;
        if (Tags->TryGetStringField(TEXT("building"), BuildingType))
        {
            double Height = 0.0;
            FString HeightText;
            if (Tags->TryGetStringField(TEXT("height"), HeightText)) Height = FCString::Atod(*HeightText);
            if (Height <= 0.0)
            {
                double Levels = 0.0;
                FString LevelsText;
                if (Tags->TryGetStringField(TEXT("building:levels"), LevelsText)) Levels = FCString::Atod(*LevelsText);
                else Tags->TryGetNumberField(TEXT("building:levels"), Levels);
                if (Levels > 0.0) Height = Levels * 3.1;
            }
            if (Height <= 0.0) Height = BuildingType.Contains(TEXT("apartments")) ? 18.0 : 8.0;
            AddBuilding(Points, FMath::Clamp(static_cast<float>(Height), 3.5f, 120.0f) * 100.0f);
            continue;
        }

        FString Highway;
        if (Tags->TryGetStringField(TEXT("highway"), Highway))
        {
            float Width = 6.0f;
            if (Highway == TEXT("motorway") || Highway == TEXT("trunk")) Width = 13.0f;
            else if (Highway == TEXT("primary")) Width = 10.0f;
            else if (Highway == TEXT("secondary")) Width = 8.0f;
            else if (Highway == TEXT("service")) Width = 4.0f;
            else if (Highway == TEXT("footway") || Highway == TEXT("path")) Width = 2.0f;
            AddRoad(Points, Width * 100.0f);
        }
    }
}

void AEarthSimCityActor::AddBuilding(const TArray<FVector2D>& Polygon, float HeightMeters)
{
    TArray<FVector2D> Ring = Polygon;
    if (Ring.Num() > 3 && Ring[0].Equals(Ring.Last(), 1.0)) Ring.Pop();
    if (Ring.Num() < 3 || Ring.Num() > 100) return;

    TArray<FVector> Vertices;
    TArray<int32> Triangles;
    TArray<FVector2D> UVs;
    TArray<FColor> Colors;
    TArray<FVector> Normals;
    TArray<FProcMeshTangent> Tangents;
    const int32 Count = Ring.Num();
    const FColor Facade(178, 174, 163);
    const FColor Roof(105, 103, 96);

    for (int32 i = 0; i < Count; ++i)
    {
        const FVector2D A = Ring[i], B = Ring[(i + 1) % Count];
        const int32 Base = Vertices.Num();
        Vertices.Add(FVector(A.X, A.Y, 0));
        Vertices.Add(FVector(B.X, B.Y, 0));
        Vertices.Add(FVector(B.X, B.Y, HeightMeters));
        Vertices.Add(FVector(A.X, A.Y, HeightMeters));
        Triangles.Add(Base); Triangles.Add(Base+1); Triangles.Add(Base+2);\n        Triangles.Add(Base); Triangles.Add(Base+2); Triangles.Add(Base+3);
        UVs.Append({FVector2D(0,0), FVector2D(1,0), FVector2D(1,HeightMeters/3.0f), FVector2D(0,HeightMeters/3.0f)});
        for (int32 j = 0; j < 4; ++j) Colors.Add(Facade);
    }

    const int32 RoofStart = Vertices.Num();
    FVector2D Center(0,0);
    for (const FVector2D& P : Ring) Center += P;
    Center /= Count;
    Vertices.Add(FVector(Center.X, Center.Y, HeightMeters));
    UVs.Add(FVector2D(0.5,0.5));
    Colors.Add(Roof);
    for (const FVector2D& P : Ring)
    {
        Vertices.Add(FVector(P.X, P.Y, HeightMeters));
        UVs.Add(FVector2D(P.X / 100.0, P.Y / 100.0));
        Colors.Add(Roof);
    }
    for (int32 i = 0; i < Count; ++i)
    {
        const int32 A = RoofStart + 1 + i;
        const int32 B = RoofStart + 1 + ((i + 1) % Count);
        Triangles.Add(RoofStart); Triangles.Add(A); Triangles.Add(B);
        Triangles.Add(B); Triangles.Add(A); Triangles.Add(RoofStart);
    }

    const int32 Section = NextSection++;
    CityMesh->CreateMeshSection(Section, Vertices, Triangles, Normals, UVs, Colors, Tangents, false);
    CityMesh->SetMaterial(Section, ResolveMaterial(BuildingMaterial));
}

void AEarthSimCityActor::AddRoad(const TArray<FVector2D>& Points, float WidthMeters)
{
    if (Points.Num() < 2) return;
    TArray<FVector> Vertices;
    TArray<int32> Triangles;
    TArray<FVector2D> UVs;
    TArray<FColor> Colors;
    TArray<FVector> Normals;
    TArray<FProcMeshTangent> Tangents;

    for (int32 i = 0; i < Points.Num(); ++i)
    {
        const FVector2D Prev = Points[FMath::Max(0, i - 1)];
        const FVector2D Next = Points[FMath::Min(Points.Num() - 1, i + 1)];
        FVector2D Direction = (Next - Prev).GetSafeNormal();
        FVector2D Side(-Direction.Y, Direction.X);
        const FVector2D A = Points[i] + Side * WidthMeters * 0.5;
        const FVector2D B = Points[i] - Side * WidthMeters * 0.5;
        Vertices.Add(FVector(A.X, A.Y, 1.0));
        Vertices.Add(FVector(B.X, B.Y, 1.0));
        UVs.Add(FVector2D(0, i * 0.08));
        UVs.Add(FVector2D(1, i * 0.08));
        Colors.Add(FColor(65, 68, 69));
        Colors.Add(FColor(65, 68, 69));
        if (i > 0)
        {
            const int32 K = (i - 1) * 2;
            Triangles.Add(K); Triangles.Add(K+2); Triangles.Add(K+1);\n            Triangles.Add(K+1); Triangles.Add(K+2); Triangles.Add(K+3);
        }
    }

    const int32 Section = NextSection++;
    CityMesh->CreateMeshSection(Section, Vertices, Triangles, Normals, UVs, Colors, Tangents, false);
    CityMesh->SetMaterial(Section, ResolveMaterial(RoadMaterial));
}