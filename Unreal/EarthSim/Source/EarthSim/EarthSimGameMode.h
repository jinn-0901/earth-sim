#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "EarthSimGameMode.generated.h"

UCLASS()
class EARTHSIM_API AEarthSimGameMode : public AGameModeBase
{
    GENERATED_BODY()

public:
    AEarthSimGameMode();
    virtual void BeginPlay() override;
};