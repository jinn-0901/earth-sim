#include "EarthSimGameMode.h"
#include "EarthSimCityActor.h"
#include "GameFramework/SpectatorPawn.h"
#include "Engine/World.h"

AEarthSimGameMode::AEarthSimGameMode()
{
    DefaultPawnClass = ASpectatorPawn::StaticClass();
}

void AEarthSimGameMode::BeginPlay()
{
    Super::BeginPlay();
    if (UWorld* World = GetWorld())
    {
        FActorSpawnParameters Params;
        Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
        World->SpawnActor<AEarthSimCityActor>(AEarthSimCityActor::StaticClass(), FVector::ZeroVector, FRotator::ZeroRotator, Params);
    }
}